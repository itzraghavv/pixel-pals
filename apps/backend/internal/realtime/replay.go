package realtime

import (
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
)

// snapshotEvery lets a replay recover after old events are trimmed, and tells a
// quiet room apart from an empty one.
const snapshotEvery = time.Minute

// roomReplay records what happens while the space owner has replay switched on.
// Private areas are never recorded: someone inside one is absent from the replay.
type roomReplay struct {
	on         bool
	snapshotAt time.Time
	append     func(activity.ReplayEvent)
	erase      func()
}

func (r *room) recordable(p point) bool { return r.grid.areas[p] == "" }

func replayUser(p participant) activity.ReplayUser {
	return activity.ReplayUser{
		UserID: p.client.UserID, Username: p.client.Username, AvatarURL: p.client.AvatarURL,
		X: p.position.X, Y: p.position.Y, Dir: p.direction,
	}
}

func (r *room) record(event activity.ReplayEvent) {
	if !r.replay.on || r.replay.append == nil {
		return
	}
	event.Time = r.now().UnixMilli()
	r.replay.append(event)
}

func (r *room) recordJoin(p participant) {
	if r.recordable(p.position) {
		user := replayUser(p)
		r.record(activity.ReplayEvent{Type: "join", User: &user})
	}
}

func (r *room) recordLeave(userID string) {
	if player, exists := r.players[userID]; exists && r.recordable(player.position) {
		r.record(activity.ReplayEvent{Type: "leave", User: &activity.ReplayUser{UserID: userID}})
	}
}

// recordMove turns a walk into or out of a private area into a leave or a join.
func (r *room) recordMove(from point, p participant) {
	visible, wasVisible := r.recordable(p.position), r.recordable(from)
	switch {
	case visible && wasVisible:
		r.record(activity.ReplayEvent{Type: "move", User: &activity.ReplayUser{
			UserID: p.client.UserID, X: p.position.X, Y: p.position.Y, Dir: p.direction,
		}})
	case visible:
		r.recordJoin(p)
	case wasVisible:
		r.record(activity.ReplayEvent{Type: "leave", User: &activity.ReplayUser{UserID: p.client.UserID}})
	}
}

func (r *room) recordChat(c *client, text string) {
	r.record(activity.ReplayEvent{Type: "chat", User: &activity.ReplayUser{UserID: c.UserID, Username: c.Username}, Text: text})
}

func (r *room) snapshot() {
	users := []activity.ReplayUser{}
	for _, player := range r.players {
		if r.recordable(player.position) {
			users = append(users, replayUser(player))
		}
	}
	r.replay.snapshotAt = r.now()
	r.record(activity.ReplayEvent{Type: "snapshot", Users: users})
}

func (r *room) tickReplay() {
	if r.replay.on && len(r.players) > 0 && r.now().Sub(r.replay.snapshotAt) >= snapshotEvery {
		r.snapshot()
	}
}

func recording(on bool) message {
	return message{"recording", map[string]bool{"enabled": on}}
}

// setRecording follows the space's setting and tells everyone when it changes.
func (r *room) setRecording(on bool) {
	if on == r.replay.on {
		return
	}
	if !on && len(r.players) > 0 {
		// Nobody's whereabouts are known from here on, so a replay must not keep showing them.
		r.record(activity.ReplayEvent{Type: "snapshot"})
	}
	r.replay.on = on
	r.broadcast("", recording(on))
}
