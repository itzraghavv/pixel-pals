package realtime

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/itzraghavv/pixel-pals/backend/internal/pal"
)

// tickInterval paces periodic room work such as pal experience and moods.
const tickInterval = 15 * time.Second

const (
	closeJoin     = 4001
	closeAccess   = 4003
	closeMissing  = 4004
	closeSlow     = 4008
	closeReplaced = 4009
)

type message struct {
	Type    string `json:"type"`
	Payload any    `json:"payload"`
}

type delivery struct {
	message
	frame *websocket.PreparedMessage
}

type closeReason struct {
	code    int
	message string
}

type identity struct {
	UserID    string `json:"userId"`
	AvatarURL string `json:"avatarUrl"`
	Username  string `json:"username"`
}

type presence struct {
	identity
	point
	Direction string    `json:"dir,omitempty"`
	Pal       *pal.View `json:"pal,omitempty"`
}

type client struct {
	identity
	pal      *companion
	out      chan delivery
	stopped  chan struct{}
	stopOnce sync.Once
	reason   closeReason
}

func newClient() *client {
	return &client{out: make(chan delivery, 256), stopped: make(chan struct{})}
}

func (c *client) stop(reason closeReason) {
	c.stopOnce.Do(func() {
		c.reason = reason
		close(c.stopped)
	})
}

type participant struct {
	client    *client
	position  point
	direction string
	proximity proximity
}

type roomCommand struct {
	run      func()
	finished chan struct{}
}

type room struct {
	commands        chan roomCommand
	done            chan struct{}
	players         map[string]participant
	grid            grid
	proximityRadius int
	proximityDirty  bool
	metrics         *metrics
	saveChat        func(chatMessage)
	saveXP          func(userID string, points int)
	saveCare        func(userID, action string)
	// claimChat runs earned, back in the room, if this person has not earned from chat lately.
	claimChat func(userID string, earned func())
	now       func() time.Time
}

func newRoom() *room {
	return &room{
		commands: make(chan roomCommand), done: make(chan struct{}),
		players: make(map[string]participant), now: time.Now,
	}
}

func (r *room) run(ctx context.Context, idle time.Duration) {
	timer := time.NewTimer(idle)
	ticker := time.NewTicker(tickInterval)
	defer close(r.done)
	defer timer.Stop()
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			for _, player := range r.players {
				r.settlePal(player.client)
				player.client.stop(closeReason{1012, "Service restart"})
			}
			return
		case <-timer.C:
			return
		case <-ticker.C:
			r.tickPals()
		case command := <-r.commands:
			wasEmpty := len(r.players) == 0
			command.run()
			for r.proximityDirty {
				r.proximityDirty = false
				r.updateProximity()
			}
			switch {
			case wasEmpty && len(r.players) > 0:
				timer.Stop()
			case !wasEmpty && len(r.players) == 0:
				timer.Reset(idle)
			}
			close(command.finished)
		}
	}
}

// Once a command is accepted, wait for its result even if the caller disconnects.
// This lets the caller clean up an accepted join before returning.
func (r *room) call(ctx context.Context, command func()) bool {
	finished := make(chan struct{})
	select {
	case <-ctx.Done():
		return false
	case <-r.done:
		return false
	case r.commands <- roomCommand{command, finished}:
		<-finished
		return true
	}
}

var errNoSpawn = errors.New("space has no free spawn tile")

func (r *room) join(c *client) error {
	position, ok := r.grid.spawn()
	if !ok {
		return errNoSpawn
	}

	r.startPal(c, r.players[c.UserID].client)
	self := r.presence(participant{client: c, position: position, direction: "down"})
	users := make([]presence, 0, len(r.players))
	for id, player := range r.players {
		if id != c.UserID {
			users = append(users, r.presence(player))
		}
	}
	c.out <- delivery{message: message{"space-joined", struct {
		Self  presence   `json:"self"`
		Users []presence `json:"users"`
	}{self, users}}}

	if old, exists := r.players[c.UserID]; exists {
		old.client.stop(closeReason{closeReplaced, "Session replaced"})
	}
	r.players[c.UserID] = participant{client: c, position: position, direction: "down"}
	r.proximityDirty = true
	r.broadcast(c.UserID, message{"user-joined", self})
	return nil
}

func (r *room) presence(p participant) presence {
	return presence{identity: p.client.identity, point: p.position, Direction: p.direction, Pal: r.palView(p.client)}
}

func (r *room) move(c *client, target point) {
	player, exists := r.players[c.UserID]
	if !exists || player.client != c {
		return
	}
	dir := direction(player.position, target)
	if dir == "" || !r.grid.free(target) {
		r.rejectMove(c)
		return
	}
	r.proximityDirty = r.proximityDirty || r.proximityEdgesChanged(c.UserID, player.position, target)
	player.position = target
	player.direction = dir
	r.players[c.UserID] = player
	r.broadcastMovement(player, c.UserID)
}

func (r *room) rejectMove(c *client) {
	if player, exists := r.players[c.UserID]; exists && player.client == c {
		if !r.send(c, message{"movement-rejected", player.position}) {
			r.leave(c)
		}
	}
}

func (r *room) broadcastMovement(player participant, except string) {
	r.broadcast(except, message{"movement", struct {
		UserID string `json:"userId"`
		point
		Direction string `json:"dir"`
	}{player.client.UserID, player.position, player.direction}})
}

func (r *room) leave(c *client) {
	if player, exists := r.players[c.UserID]; exists && player.client == c {
		r.departed(c.UserID)
		delete(r.players, c.UserID)
		r.proximityDirty = true
		r.broadcast("", message{"user-left", map[string]string{"userId": c.UserID}})
	}
}

func (r *room) send(c *client, msg message) bool {
	return r.enqueue(c, delivery{message: msg})
}

func (r *room) enqueue(c *client, msg delivery) bool {
	select {
	case <-c.stopped:
		return false
	default:
	}
	select {
	case c.out <- msg:
		return true
	default:
		c.stop(closeReason{closeSlow, "Slow consumer"})
		return false
	}
}

func (r *room) broadcast(except string, msg message) {
	if r.metrics != nil {
		start := time.Now()
		defer func() { r.metrics.broadcast.Observe(time.Since(start).Seconds()) }()
	}
	pending := []message{msg}
	for len(pending) > 0 {
		current := pending[0]
		pending = pending[1:]
		wire, _ := json.Marshal(current)
		frame, _ := websocket.NewPreparedMessage(websocket.TextMessage, wire)
		out := delivery{message: current, frame: frame}
		for id, player := range r.players {
			if id == except || r.enqueue(player.client, out) {
				continue
			}
			r.departed(id)
			delete(r.players, id)
			r.proximityDirty = true
			pending = append(pending, message{"user-left", map[string]string{"userId": id}})
		}
		except = ""
	}
}

// departed runs while the player is still in the room, just before removal.
func (r *room) departed(userID string) {
	r.settlePal(r.players[userID].client)
}
