package realtime

import (
	"testing"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
)

func TestFocusedCountsOnlyFocusPhases(t *testing.T) {
	start := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	timer := &activity.FocusTimer{StartedAt: start, FocusSeconds: 60, BreakSeconds: 30}
	for elapsed, want := range map[int]int{-5: 0, 0: 0, 45: 45, 60: 60, 89: 60, 90: 60, 100: 70, 200: 140} {
		if got := focused(timer, start.Add(time.Duration(elapsed)*time.Second)); got != want {
			t.Errorf("after %ds: got %d, want %d", elapsed, got, want)
		}
	}
}

// focusRoom drives a room directly, with a clock the test controls.
type focusRoom struct {
	*room
	now    time.Time
	earned map[string]int
	saved  *activity.FocusTimer
}

func newFocusRoom() *focusRoom {
	f := &focusRoom{room: newRoom(false), now: time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC), earned: map[string]int{}}
	f.grid = grid{width: 5, height: 5, blocked: make([]bool, 25)}
	f.room.now = func() time.Time { return f.now }
	f.focus.credit = func(id string, _ time.Time, seconds int) { f.earned[id] += seconds }
	f.focus.save = func(timer *activity.FocusTimer) { f.saved = timer }
	return f
}

func (f *focusRoom) enter(t *testing.T, id string) *client {
	t.Helper()
	c := newClient()
	c.identity = identity{UserID: id, Username: id}
	if err := f.join(c); err != nil {
		t.Fatal(err)
	}
	return c
}

func (f *focusRoom) wait(seconds int) { f.now = f.now.Add(time.Duration(seconds) * time.Second) }

func TestFocusSessionCreditsPresentMembers(t *testing.T) {
	f := newFocusRoom()
	ada, bob := f.enter(t, "ada"), f.enter(t, "bob")
	f.focusCommand(ada, focusRequest{Action: "start", FocusMinutes: 1, BreakMinutes: 1})
	f.wait(20)
	f.focusCommand(bob, focusRequest{Action: "join"})
	f.wait(20)
	f.tickFocus()
	f.leave(bob) // Bob keeps 20s and earns nothing while away.
	f.wait(100)  // 140s in: 60s focus, 60s break, 20s focus.
	bob = f.enter(t, "bob")
	f.wait(10)
	f.focusCommand(bob, focusRequest{Action: "leave"})
	f.focusCommand(ada, focusRequest{Action: "stop"})
	if f.earned["ada"] != 90 || f.earned["bob"] != 30 {
		t.Fatalf("earned %v", f.earned)
	}
	if f.saved != nil || f.focus.timer != nil {
		t.Fatal("stop left a timer behind")
	}
}

func TestFocusStopNeedsMembershipOrOwnership(t *testing.T) {
	f := newFocusRoom()
	ada, bob := f.enter(t, "ada"), f.enter(t, "bob")
	f.focusCommand(ada, focusRequest{Action: "start", FocusMinutes: 25, BreakMinutes: 5})
	f.focusCommand(bob, focusRequest{Action: "stop"})
	if f.focus.timer == nil {
		t.Fatal("a bystander stopped the timer")
	}
	bob.owner = true
	f.focusCommand(bob, focusRequest{Action: "stop"})
	if f.focus.timer != nil {
		t.Fatal("the owner could not stop the timer")
	}
}

func TestFocusRequestLimits(t *testing.T) {
	defaults := focusRequest{Action: "start"}
	if !defaults.normalize() || defaults.FocusMinutes != 25 || defaults.BreakMinutes != 5 {
		t.Fatalf("defaults: %+v", defaults)
	}
	for _, bad := range []focusRequest{
		{Action: "pause"}, {Action: "start", FocusMinutes: 121}, {Action: "start", BreakMinutes: -1},
	} {
		if bad.normalize() {
			t.Errorf("accepted %+v", bad)
		}
	}
}

func TestRestoreFocusIgnoresExpiredTimers(t *testing.T) {
	f := newFocusRoom()
	f.restoreFocus(&activity.FocusTimer{StartedAt: f.now.Add(-13 * time.Hour), FocusSeconds: 60, BreakSeconds: 60})
	if f.focus.timer != nil {
		t.Fatal("restored an expired timer")
	}
}
