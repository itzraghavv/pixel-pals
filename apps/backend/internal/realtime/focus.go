package realtime

import (
	"slices"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
)

const (
	defaultFocusMinutes = 25
	defaultBreakMinutes = 5
	maxFocusMinutes     = 120
	maxBreakMinutes     = 60
)

type focusRequest struct {
	Action       string `json:"action"`
	FocusMinutes int    `json:"focusMinutes"`
	BreakMinutes int    `json:"breakMinutes"`
}

// normalize applies the default lengths. It reports whether the request is valid.
func (f *focusRequest) normalize() bool {
	switch f.Action {
	case "join", "leave", "stop":
		return true
	case "start":
		if f.FocusMinutes == 0 {
			f.FocusMinutes = defaultFocusMinutes
		}
		if f.BreakMinutes == 0 {
			f.BreakMinutes = defaultBreakMinutes
		}
		return f.FocusMinutes >= 1 && f.FocusMinutes <= maxFocusMinutes &&
			f.BreakMinutes >= 1 && f.BreakMinutes <= maxBreakMinutes
	}
	return false
}

type focusState struct {
	Running      bool       `json:"running"`
	StartedAt    *time.Time `json:"startedAt,omitempty"`
	FocusSeconds int        `json:"focusSeconds,omitempty"`
	BreakSeconds int        `json:"breakSeconds,omitempty"`
	StartedBy    string     `json:"startedBy,omitempty"`
	Participants []string   `json:"participants"`
	ServerTime   time.Time  `json:"serverTime"`
}

// roomFocus is one room's view of its shared timer.
type roomFocus struct {
	timer *activity.FocusTimer
	// since is how far each present member's focus time has been recorded.
	since  map[string]time.Time
	save   func(*activity.FocusTimer)
	credit func(userID string, at time.Time, seconds int)
	// pending means that a stored timer may exist but could not be read yet; reload tries again.
	pending bool
	reload  func()
}

// focused is the focus time that has passed by t, in whole seconds.
func focused(timer *activity.FocusTimer, t time.Time) int {
	elapsed := int(t.Sub(timer.StartedAt) / time.Second)
	if elapsed <= 0 {
		return 0
	}
	cycle := timer.FocusSeconds + timer.BreakSeconds
	return elapsed/cycle*timer.FocusSeconds + min(elapsed%cycle, timer.FocusSeconds)
}

func (r *room) focusMember(userID string) bool {
	return r.focus.timer != nil && slices.Contains(r.focus.timer.Members, userID)
}

// recordFocus credits a present member for the focus time since the last record.
func (r *room) recordFocus(userID string) {
	since, ok := r.focus.since[userID]
	if !ok || r.focus.timer == nil {
		return
	}
	now := r.now()
	if seconds := focused(r.focus.timer, now) - focused(r.focus.timer, since); seconds > 0 {
		r.focus.since[userID] = now
		if r.focus.credit != nil {
			r.focus.credit(userID, now, seconds)
		}
		r.earnFocus(userID, seconds)
	}
}

func (r *room) recordAllFocus() {
	for userID := range r.focus.since {
		r.recordFocus(userID)
	}
}

func (r *room) focusState() focusState {
	state := focusState{Participants: []string{}, ServerTime: r.now().UTC()}
	if t := r.focus.timer; t != nil {
		started := t.StartedAt.UTC()
		state.Running, state.StartedAt, state.StartedBy = true, &started, t.StartedBy
		state.FocusSeconds, state.BreakSeconds = t.FocusSeconds, t.BreakSeconds
		state.Participants = append(state.Participants, t.Members...)
	}
	return state
}

// restoreFocus adopts a stored timer when a room is created.
func (r *room) restoreFocus(timer *activity.FocusTimer) {
	if timer != nil && timer.FocusSeconds > 0 && timer.BreakSeconds > 0 && r.now().Sub(timer.StartedAt) < activity.FocusTimerTTL {
		r.focus.timer = timer
	}
}

// focusLoaded finishes a load that failed when the room opened.
func (r *room) focusLoaded(timer *activity.FocusTimer) {
	if !r.focus.pending {
		return
	}
	r.focus.pending = false
	r.restoreFocus(timer)
	if r.focus.timer == nil {
		return
	}
	for userID := range r.players {
		if r.focusMember(userID) {
			r.focus.since[userID] = r.now()
		}
	}
	r.broadcast("", message{"focus", r.focusState()})
}

func (r *room) saveFocus() {
	if r.focus.save == nil {
		return
	}
	var snapshot *activity.FocusTimer
	if r.focus.timer != nil {
		copied := *r.focus.timer
		copied.Members = slices.Clone(copied.Members)
		snapshot = &copied
	}
	r.focus.save(snapshot)
}

func (r *room) focusCommand(c *client, in focusRequest) {
	player, exists := r.players[c.UserID]
	if !exists || player.client != c {
		return
	}
	switch in.Action {
	case "start":
		if r.focus.pending {
			r.focus.reload() // Starting now could overwrite a timer that is still running.
			return
		}
		if r.focus.timer != nil {
			return
		}
		r.focus.timer = &activity.FocusTimer{
			StartedAt: r.now().UTC(), StartedBy: c.UserID, Members: []string{c.UserID},
			FocusSeconds: in.FocusMinutes * 60, BreakSeconds: in.BreakMinutes * 60,
		}
		r.focus.since = map[string]time.Time{c.UserID: r.now()}
	case "join":
		if r.focus.timer == nil || r.focusMember(c.UserID) {
			return
		}
		r.focus.timer.Members = append(r.focus.timer.Members, c.UserID)
		r.focus.since[c.UserID] = r.now()
	case "leave":
		if !r.focusMember(c.UserID) {
			return
		}
		r.recordFocus(c.UserID)
		delete(r.focus.since, c.UserID)
		r.focus.timer.Members = slices.DeleteFunc(r.focus.timer.Members, func(id string) bool { return id == c.UserID })
	case "stop":
		// Bystanders cannot end other people's session; the space owner can.
		if r.focus.timer == nil || (!r.focusMember(c.UserID) && !c.owner) {
			return
		}
		r.stopFocus()
		return
	}
	r.saveFocus()
	r.broadcast("", message{"focus", r.focusState()})
}

func (r *room) stopFocus() {
	r.recordAllFocus()
	r.focus.timer = nil
	clear(r.focus.since)
	r.saveFocus()
	r.broadcast("", message{"focus", r.focusState()})
}

// tickFocus records progress regularly, so a crash loses little, and expires old timers.
func (r *room) tickFocus() {
	if r.focus.pending {
		r.focus.reload()
		return
	}
	if r.focus.timer == nil {
		return
	}
	if r.now().Sub(r.focus.timer.StartedAt) >= activity.FocusTimerTTL {
		r.stopFocus()
		return
	}
	r.recordAllFocus()
}
