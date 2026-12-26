package realtime

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/auth"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	joinTimeout  = 5 * time.Second
	pingInterval = 20 * time.Second
	pongTimeout  = 45 * time.Second
	writeTimeout = 5 * time.Second
	roomIdle     = 60 * time.Second
	readLimit    = 8 << 10

	focusLoadTimeout = 500 * time.Millisecond
)

type Repository interface {
	GetSpace(context.Context, string) (db.Space, error)
	GetSpaceElements(context.Context, string) ([]db.GetSpaceElementsRow, error)
	GetSpaceAreaTiles(context.Context, string) ([]db.GetSpaceAreaTilesRow, error)
	IsMember(context.Context, db.IsMemberParams) (bool, error)
	UserByID(context.Context, string) (db.User, error)
	BulkMetadata(context.Context, []string) ([]db.BulkMetadataRow, error)
	CreateChatMessages(context.Context, db.CreateChatMessagesParams) error
	AddFocusSeconds(context.Context, db.AddFocusSecondsParams) error
	GetPal(context.Context, string) (db.Pal, error)
	AddPalXP(context.Context, db.AddPalXPParams) error
	PetPal(context.Context, string) error
	FeedPal(context.Context, string) error
	ListChatMessages(context.Context, db.ListChatMessagesParams) ([]db.ListChatMessagesRow, error)
	TrimChatMessages(context.Context, string) error
}

type Options struct {
	Origins         []string
	Compat          bool
	AllowOverlap    bool
	ProximityRadius int
	// Focus stores shared timers and leaderboards. Focus rooms are off without it.
	Focus FocusStore
	// Care limits the experience from petting, feeding and chat. Care earns none without it.
	Care CareStore
	// Replay keeps recorded events. Spaces are not recorded without it.
	Replay ReplayStore
	// Desks keeps pair-coding desks. There are none without it.
	Desks DeskStore
	// Host answers "@host" questions with a paid model API. There is no AI host
	// without both it and a budget.
	Host       HostModel
	HostBudget HostBudget
}

type ReplayStore interface {
	Append(context.Context, string, activity.ReplayEvent) error
	Delete(context.Context, string) error
}

type CareStore interface {
	Claim(ctx context.Context, carer, owner, action string) (bool, error)
	ClaimChat(ctx context.Context, userID string) (bool, error)
}

type FocusStore interface {
	Timer(context.Context, string) (*activity.FocusTimer, error)
	SetTimer(context.Context, string, *activity.FocusTimer) error
	AddScore(ctx context.Context, spaceID, userID string, at time.Time, seconds int) error
}

type Server struct {
	repo     Repository
	tokens   auth.Tokens
	options  Options
	log      *slog.Logger
	upgrader websocket.Upgrader
	metrics  *metrics

	ctx         context.Context
	cancel      context.CancelFunc
	mu          sync.Mutex
	rooms       map[string]*room
	clients     map[*client]struct{}
	connections sync.WaitGroup
	roomWorkers sync.WaitGroup

	tasks       *tasks
	recordings  *tasks // apart, because footsteps are many and must not push out other records
	chats       chan chatRecord
	chatsDone   chan struct{}
	chatMu      sync.Mutex
	chatQueued  map[string]int // messages waiting to be saved, by space
	chatCtx     context.Context
	cancelChats context.CancelFunc
	drainOnce   sync.Once

	hostWork  sync.WaitGroup
	hostSlots chan struct{}
}

func NewServer(repo Repository, tokens auth.Tokens, options Options, log *slog.Logger) *Server {
	ctx, cancel := context.WithCancel(context.Background())
	s := &Server{
		repo: repo, tokens: tokens, options: options, log: log, metrics: newMetrics(),
		ctx: ctx, cancel: cancel, rooms: make(map[string]*room), clients: make(map[*client]struct{}),
		chats: make(chan chatRecord, chatQueueSize), chatsDone: make(chan struct{}),
		hostSlots:  make(chan struct{}, maxHostInFlight),
		chatQueued: make(map[string]int),
	}
	// Separate from ctx so queued messages survive the start of a shutdown.
	s.chatCtx, s.cancelChats = context.WithCancel(context.Background())
	go s.writeChats()
	s.tasks, s.recordings = s.startTasks(), s.startTasks()
	s.upgrader.HandshakeTimeout = writeTimeout
	s.upgrader.CheckOrigin = func(r *http.Request) bool {
		originsSent := r.Header.Values("Origin")
		if len(originsSent) == 0 {
			return true // CLI and service clients do not send an Origin.
		}
		if len(originsSent) != 1 {
			return false
		}
		for _, allowed := range options.Origins {
			if originsSent[0] == allowed {
				return true
			}
		}
		return false
	}
	return s
}

func (s *Server) Shutdown() {
	s.mu.Lock()
	for c := range s.clients {
		c.stop(closeReason{1012, "Service restart"})
	}
	s.cancel()
	s.mu.Unlock()
	s.connections.Wait()
	s.roomWorkers.Wait()
	s.hostWork.Wait()
	s.drainOnce.Do(func() {
		s.drainChats()
		var draining sync.WaitGroup
		for _, t := range []*tasks{s.tasks, s.recordings} {
			draining.Go(t.drain)
		}
		draining.Wait()
	})
}

func (s *Server) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	c := newClient()
	s.mu.Lock()
	if s.ctx.Err() != nil {
		s.mu.Unlock()
		http.Error(w, "Service restarting", http.StatusServiceUnavailable)
		return
	}
	s.connections.Add(1)
	s.clients[c] = struct{}{}
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.clients, c)
		s.mu.Unlock()
		s.connections.Done()
	}()

	conn, err := s.upgrader.Upgrade(w, req, nil)
	if err != nil {
		return
	}
	s.metrics.connections.Inc()
	defer s.metrics.connections.Dec()
	defer conn.Close()
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer conn.Close()
		s.writePump(conn, c)
	}()
	defer func() {
		c.stop(closeReason{websocket.CloseNormalClosure, ""})
		<-done
	}()

	conn.SetReadLimit(readLimit)
	deadline := time.Now().Add(joinTimeout)
	_ = conn.SetReadDeadline(deadline)
	var first inbound
	for {
		var ok bool
		first, ok, err = s.readMessage(conn)
		if err != nil {
			c.stop(closeReason{closeJoin, "Join required within five seconds"})
			return
		}
		if ok {
			break
		}
	}
	var join struct {
		SpaceID string `json:"spaceId"`
		Token   string `json:"token"`
	}
	if first.Type != "join" || json.Unmarshal(first.Payload, &join) != nil || join.SpaceID == "" || len(join.SpaceID) > 128 {
		c.stop(closeReason{closeJoin, "First message must be join"})
		return
	}
	if ids, exists := req.URL.Query()["spaceId"]; exists && (len(ids) != 1 || ids[0] != join.SpaceID) {
		c.stop(closeReason{closeAccess, "Join must match the routing spaceId"})
		return
	}

	ctx, cancel := context.WithDeadline(s.ctx, deadline)
	r, reason := s.join(ctx, c, join.SpaceID, join.Token)
	cancel()
	if r == nil {
		c.stop(reason)
		return
	}
	defer r.call(s.ctx, func() { r.leave(c) })
	joined := time.Now()
	s.log.Info("realtime joined", "user_id", c.UserID, "space_id", join.SpaceID)
	defer func() {
		s.log.Info("realtime left", "user_id", c.UserID, "space_id", join.SpaceID, "duration_ms", time.Since(joined).Milliseconds())
	}()
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(pongTimeout)) })
	_ = conn.SetReadDeadline(time.Now().Add(pongTimeout))
	moves, chats, actions := newBucket(20, 20), newBucket(5, 10), newBucket(5, 10)
	edits, cursors := newBucket(30, 60), newBucket(20, 40)
	if s.options.Desks != nil {
		conn.SetReadLimit(deskReadLimit)
	}
	reactions := newBucket(2, 4)
	for {
		msg, ok, err := s.readMessage(conn)
		if err != nil {
			return
		}
		// Only desk documents need more than this.
		if !ok || len(msg.Payload) > readLimit && !strings.HasPrefix(msg.Type, "desk-") {
			continue
		}
		switch msg.Type {
		case "move":
			if !moves.allow(time.Now()) {
				continue
			}
			var target struct {
				X *int `json:"x"`
				Y *int `json:"y"`
			}
			if json.Unmarshal(msg.Payload, &target) != nil || target.X == nil || target.Y == nil {
				r.call(s.ctx, func() { r.rejectMove(c) })
				continue
			}
			r.call(s.ctx, func() { r.move(c, point{*target.X, *target.Y}) })
		case "chat":
			var chat chatRequest
			if json.Unmarshal(msg.Payload, &chat) == nil && chat.normalize() && chats.allow(time.Now()) {
				r.call(s.ctx, func() { r.chat(c, chat) })
				if chat.Channel == channelSpace {
					s.askHost(r, join.SpaceID, c, chat.Text)
				}
			}
		case "focus":
			var request focusRequest
			if s.options.Focus != nil && json.Unmarshal(msg.Payload, &request) == nil && request.normalize() && actions.allow(time.Now()) {
				r.call(s.ctx, func() { r.focusCommand(c, request) })
			}
		case "desk", "desk-update", "desk-snapshot", "desk-cursor":
			s.deskMessage(r, c, msg, &edits, &cursors)
		case "game":
			var request gameRequest
			if json.Unmarshal(msg.Payload, &request) == nil && request.valid() && actions.allow(time.Now()) {
				r.call(s.ctx, func() { r.gameCommand(c, request) })
			}
		case "pal":
			var request palRequest
			if json.Unmarshal(msg.Payload, &request) == nil && request.valid() && actions.allow(time.Now()) {
				s.care(r, c, request)
			}
		case "emote":
			var request emoteRequest
			if json.Unmarshal(msg.Payload, &request) == nil && request.valid() && reactions.allow(time.Now()) {
				r.call(s.ctx, func() { r.emote(c, request) })
			}
		case "ping":
			var ping struct {
				T json.RawMessage `json:"t"`
			}
			if json.Unmarshal(msg.Payload, &ping) == nil && ping.T != nil {
				r.call(s.ctx, func() {
					if !r.send(c, message{"pong", ping}) {
						r.leave(c)
					}
				})
			}
		}
	}
}

func (s *Server) join(ctx context.Context, c *client, spaceID, token string) (*room, closeReason) {
	claims, err := s.tokens.Verify(token)
	if err != nil {
		return nil, closeReason{closeAccess, "Invalid access token"}
	}
	space, err := service.AuthorizeSpace(ctx, s.repo, spaceID, claims.Subject)
	if err != nil {
		switch {
		case service.Missing(err):
			return nil, closeReason{closeMissing, "Space not found"}
		case errors.Is(err, service.ErrSpaceMembership):
			return nil, closeReason{closeAccess, "Space membership required"}
		default:
			return nil, s.joinError(ctx, err)
		}
	}
	user, err := s.repo.UserByID(ctx, claims.Subject)
	if service.Missing(err) {
		return nil, closeReason{closeAccess, "User not found"}
	}
	if err != nil {
		return nil, s.joinError(ctx, err)
	}
	c.identity = identity{UserID: user.ID, Username: user.Username}
	c.owner = space.CreatorID == user.ID
	if user.AvatarID.Valid {
		metadata, err := s.repo.BulkMetadata(ctx, []string{user.ID})
		if err != nil {
			return nil, s.joinError(ctx, err)
		}
		if len(metadata) > 0 {
			c.AvatarURL = metadata[0].ImageUrl
		}
	}

	switch own, err := s.repo.GetPal(ctx, user.ID); {
	case err == nil:
		c.pal = &companion{Pal: own}
	case !service.Missing(err):
		return nil, s.joinError(ctx, err)
	}

	for ctx.Err() == nil {
		r := s.getRoom(spaceID)
		if r == nil {
			break
		}
		if !r.call(ctx, func() {
			if r.grid.blocked == nil {
				err = s.loadGrid(ctx, r, space)
				if err != nil {
					return
				}
				s.loadFocus(ctx, r, spaceID)
				s.loadDesks(ctx, r, spaceID)
				r.replay.on = space.ReplayEnabled
			}
			if ctx.Err() == nil {
				err = r.join(c)
			} else {
				err = ctx.Err()
			}
		}) {
			continue
		}
		if errors.Is(err, errNoSpawn) {
			return nil, closeReason{1013, err.Error()}
		}
		if err != nil {
			return nil, s.joinError(ctx, err)
		}
		return r, closeReason{}
	}
	return nil, s.joinError(ctx, ctx.Err())
}

func (s *Server) joinError(ctx context.Context, err error) closeReason {
	if s.ctx.Err() != nil {
		return closeReason{1012, "Service restart"}
	}
	if ctx.Err() != nil {
		return closeReason{closeJoin, "Join timed out"}
	}
	s.log.Error("realtime join failed", "error", err)
	return closeReason{1011, "Could not join space"}
}

func (s *Server) loadGrid(ctx context.Context, r *room, space db.Space) error {
	elements, err := s.repo.GetSpaceElements(ctx, space.ID)
	if err != nil {
		return err
	}
	areas, err := s.repo.GetSpaceAreaTiles(ctx, space.ID)
	if err != nil {
		return err
	}
	g, err := newGrid(space, elements)
	if err != nil {
		return err
	}
	g.areas = make(map[point]string, len(areas))
	for _, area := range areas {
		p := point{int(area.X), int(area.Y)}
		if g.free(p) {
			g.areas[p] = area.AreaID
		}
	}
	r.grid = g
	return nil
}

func (s *Server) getRoom(spaceID string) *room {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil {
		return nil
	}
	if r := s.rooms[spaceID]; r != nil {
		select {
		case <-r.done:
		default:
			return r
		}
	}
	r := newRoom(s.options.Compat)
	r.allowOverlap = s.options.AllowOverlap
	r.proximityRadius = s.options.ProximityRadius
	r.metrics = s.metrics
	r.host = s.options.Host != nil && s.options.HostBudget != nil
	r.saveChat = func(chat chatMessage) { s.queueChat(chatRecord{spaceID, chat}) }
	s.bindFocus(r, spaceID)
	s.bindPals(r)
	s.bindReplay(r, spaceID)
	s.bindDesks(r, spaceID)
	s.rooms[spaceID] = r
	s.roomWorkers.Add(1)
	s.metrics.rooms.Inc()
	go func() {
		defer s.roomWorkers.Done()
		defer s.metrics.rooms.Dec()
		r.run(s.ctx, roomIdle)
		s.mu.Lock()
		if s.rooms[spaceID] == r {
			delete(s.rooms, spaceID)
		}
		s.mu.Unlock()
	}()
	return r
}

type inbound struct {
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

func (s *Server) readMessage(conn *websocket.Conn) (inbound, bool, error) {
	kind, data, err := conn.ReadMessage()
	if err == nil {
		s.metrics.in.Inc()
	}
	var msg inbound
	ok := err == nil && kind == websocket.TextMessage && json.Unmarshal(data, &msg) == nil && msg.Type != ""
	return msg, ok, err
}

func (s *Server) writePump(conn *websocket.Conn, c *client) {
	ticker := time.NewTicker(pingInterval)
	defer ticker.Stop()
	write := func(msg delivery) error {
		_ = conn.SetWriteDeadline(time.Now().Add(writeTimeout))
		var err error
		if msg.frame == nil {
			err = conn.WriteJSON(msg.message)
		} else {
			err = conn.WritePreparedMessage(msg.frame)
		}
		if err == nil {
			s.metrics.out.Inc()
		}
		return err
	}
	closeConnection := func() {
		reason := c.reason
		if reason.code == 1012 {
			_ = write(delivery{message: message{"error", map[string]string{"code": "server-restart", "message": reason.message}}})
		} else if reason.code != websocket.CloseNormalClosure {
			_ = write(delivery{message: message{"error", struct {
				Code    int    `json:"code"`
				Message string `json:"message"`
			}{reason.code, reason.message}}})
		}
		_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(reason.code, reason.message), time.Now().Add(writeTimeout))
	}
	for {
		// Prioritize a close request over queued broadcasts.
		select {
		case <-c.stopped:
			closeConnection()
			return
		default:
		}
		select {
		case <-c.stopped:
			closeConnection()
			return
		case msg := <-c.out:
			if write(msg) != nil {
				return
			}
		case <-ticker.C:
			if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeTimeout)) != nil {
				return
			}
		}
	}
}

func (s *Server) bindFocus(r *room, spaceID string) {
	store := s.options.Focus
	if store == nil {
		return
	}
	r.focus.reload = func() { go s.reloadFocus(r, spaceID) }
	r.focus.save = func(timer *activity.FocusTimer) {
		s.later(func(ctx context.Context) error { return store.SetTimer(ctx, spaceID, timer) })
	}
	r.focus.credit = func(userID string, at time.Time, seconds int) {
		s.later(func(ctx context.Context) error {
			day := pgtype.Date{Time: at.UTC().Truncate(24 * time.Hour), Valid: true}
			return errors.Join(
				s.repo.AddFocusSeconds(ctx, db.AddFocusSecondsParams{UserID: userID, Day: day, Seconds: int32(seconds)}),
				store.AddScore(ctx, spaceID, userID, at, seconds),
			)
		})
	}
}

// loadFocus restores a timer that outlived its room. Redis must not hold up joining, so a slow
// or failed read is repeated in the background.
func (s *Server) loadFocus(ctx context.Context, r *room, spaceID string) {
	if s.options.Focus == nil {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, focusLoadTimeout)
	defer cancel()
	timer, err := s.options.Focus.Timer(ctx, spaceID)
	if err != nil {
		r.focus.pending = true
		s.log.Warn("could not load focus timer", "space_id", spaceID, "error", err)
		return
	}
	r.restoreFocus(timer)
}

func (s *Server) bindPals(r *room) {
	r.saveXP = func(userID string, points int) {
		s.later(func(ctx context.Context) error {
			return s.repo.AddPalXP(ctx, db.AddPalXPParams{UserID: userID, Points: int64(points)})
		})
	}
	r.saveCare = func(userID, action string) {
		s.later(func(ctx context.Context) error {
			if action == "pet" {
				return s.repo.PetPal(ctx, userID)
			}
			return s.repo.FeedPal(ctx, userID)
		})
	}
	if s.options.Care == nil {
		return
	}
	r.claimChat = func(userID string, earned func()) {
		s.later(func(ctx context.Context) error {
			first, err := s.options.Care.ClaimChat(ctx, userID)
			if first {
				r.call(s.ctx, earned)
			}
			return err
		})
	}
}

// care asks Redis away from the connection, so its own movement never waits for the answer.
func (s *Server) care(r *room, c *client, request palRequest) {
	happened := false
	r.call(s.ctx, func() { happened = r.care(c, request) })
	if !happened || s.options.Care == nil {
		return
	}
	s.later(func(ctx context.Context) error {
		first, err := s.options.Care.Claim(ctx, c.UserID, request.UserID, request.Action)
		if first {
			r.call(s.ctx, func() { r.rewardCare(request.UserID) })
		}
		return err
	})
}

func (s *Server) reloadFocus(r *room, spaceID string) {
	ctx, cancel := context.WithTimeout(s.ctx, taskTimeout)
	defer cancel()
	timer, err := s.options.Focus.Timer(ctx, spaceID)
	if err != nil {
		s.log.Warn("could not load focus timer", "space_id", spaceID, "error", err)
		return
	}
	r.call(s.ctx, func() { r.focusLoaded(timer) })
}

func (s *Server) bindReplay(r *room, spaceID string) {
	store := s.options.Replay
	if store == nil {
		return
	}
	r.replay.append = func(event activity.ReplayEvent) {
		s.enqueue(s.recordings, func(ctx context.Context) error { return store.Append(ctx, spaceID, event) })
	}
	r.replay.erase = func() {
		s.enqueue(s.recordings, func(ctx context.Context) error { return store.Delete(ctx, spaceID) })
	}
}
