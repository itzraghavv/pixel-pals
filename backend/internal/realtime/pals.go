package realtime

import (
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/pal"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	// Experience: one per minute in a space, two per minute focused, one per chat
	// minute, and two for care.
	timeXPEvery  = time.Minute
	focusXPEvery = 30 // seconds
	chatXPEvery  = time.Minute
	careXP       = 2
	// careReach is how close someone must stand to another person's pal.
	careReach = 2
)

// companion is a connected player's pal and what they have earned towards it. The
// room goroutine owns it once the player has joined.
type companion struct {
	db.Pal
	countedUntil time.Time
	focusSeconds int
	chatAt       time.Time
	mood         string // as the room last heard it
}

type palRequest struct {
	Action string `json:"action"`
	UserID string `json:"userId"`
}

func (p palRequest) valid() bool {
	return (p.Action == "pet" || p.Action == "feed") && p.UserID != "" && len(p.UserID) <= 128
}

func (r *room) palView(c *client) *pal.View {
	if c.pal == nil {
		return nil
	}
	view := pal.ViewOf(c.pal.Pal, r.now())
	return &view
}

func (r *room) broadcastPal(c *client) {
	view := r.palView(c)
	c.pal.mood = view.Mood
	r.broadcast("", message{"pal", struct {
		UserID string    `json:"userId"`
		Pal    *pal.View `json:"pal"`
	}{c.UserID, view}})
}

// earn adds experience and tells the room when it changes what people see.
func (r *room) earn(c *client, points int) {
	if c.pal == nil || points <= 0 {
		return
	}
	before := pal.Level(c.pal.Xp)
	c.pal.Xp += int64(points)
	if r.saveXP != nil {
		r.saveXP(c.UserID, points)
	}
	if pal.Level(c.pal.Xp) == before {
		return
	}
	select {
	case <-c.stopped: // They are being removed, so nobody will see the new level here.
	default:
		r.broadcastPal(c)
	}
}

func (r *room) earnFocus(userID string, seconds int) {
	player, exists := r.players[userID]
	if !exists || player.client.pal == nil {
		return
	}
	companion := player.client.pal
	companion.focusSeconds += seconds
	points := companion.focusSeconds / focusXPEvery
	companion.focusSeconds %= focusXPEvery
	r.earn(player.client, points)
}

func (r *room) earnChat(c *client) {
	if c.pal != nil && r.now().Sub(c.pal.chatAt) >= chatXPEvery {
		c.pal.chatAt = r.now()
		if r.claimChat == nil {
			r.earn(c, 1)
			return
		}
		// Joining again starts with an empty chatAt, so the lasting limit is checked elsewhere.
		r.claimChat(c.UserID, func() { r.earn(c, 1) })
	}
}

// startPal begins counting time. A session that replaces another carries on where it was.
func (r *room) startPal(c *client, replaced *client) {
	if c.pal == nil {
		return
	}
	c.pal.countedUntil = r.now()
	c.pal.mood = r.palView(c).Mood
	if replaced != nil && replaced.pal != nil {
		r.settlePal(replaced)
		old := replaced.pal
		c.pal.countedUntil, c.pal.focusSeconds, c.pal.chatAt = old.countedUntil, old.focusSeconds, old.chatAt
		c.pal.Xp = max(c.pal.Xp, old.Xp) // The newest points may not be saved yet.
	}
}

// settlePal awards the whole minutes spent in the space since the last time.
func (r *room) settlePal(c *client) {
	if companion := c.pal; companion != nil {
		minutes := int(r.now().Sub(companion.countedUntil) / timeXPEvery)
		companion.countedUntil = companion.countedUntil.Add(time.Duration(minutes) * timeXPEvery)
		r.earn(c, minutes)
	}
}

// tickPals awards time and tells the room about moods that have faded.
func (r *room) tickPals() {
	for _, player := range r.players {
		c := player.client
		r.settlePal(c)
		if c.pal != nil && r.palView(c).Mood != c.pal.mood {
			r.broadcastPal(c)
		}
	}
}

// care pets or feeds a pal that is close enough. It reports whether it happened.
func (r *room) care(c *client, in palRequest) bool {
	carer, exists := r.players[c.UserID]
	if !exists || carer.client != c {
		return false
	}
	target, exists := r.players[in.UserID]
	if !exists || target.client.pal == nil {
		return false
	}
	dx, dy := carer.position.X-target.position.X, carer.position.Y-target.position.Y
	if max(dx, -dx, dy, -dy) > careReach {
		return false
	}
	now := pgtype.Timestamptz{Time: r.now(), Valid: true}
	before := r.palView(target.client).Mood
	if in.Action == "pet" {
		target.client.pal.PettedAt = now
	} else {
		target.client.pal.FedAt = now
	}
	if r.saveCare != nil {
		r.saveCare(in.UserID, in.Action)
	}
	r.broadcast("", message{"pal-reaction", map[string]string{"userId": in.UserID, "byUserId": c.UserID, "action": in.Action}})
	if r.palView(target.client).Mood != before {
		r.broadcastPal(target.client)
	}
	return true
}

// rewardCare gives the cared-for pal its experience, if they are still here.
func (r *room) rewardCare(userID string) {
	if target, exists := r.players[userID]; exists {
		r.earn(target.client, careXP)
	}
}
