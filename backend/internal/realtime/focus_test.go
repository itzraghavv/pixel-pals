package realtime

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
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

// timerStore keeps timers in memory, like Redis does between restarts.
type timerStore struct {
	mu    sync.Mutex
	timer *activity.FocusTimer
	down  bool
}

func (s *timerStore) Timer(context.Context, string) (*activity.FocusTimer, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.down {
		return nil, errors.New("redis down")
	}
	return s.timer, nil
}

func (s *timerStore) SetTimer(_ context.Context, _ string, timer *activity.FocusTimer) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.timer = timer
	return nil
}

func (s *timerStore) AddScore(context.Context, string, string, time.Time, int) error { return nil }

func (s *timerStore) setDown(down bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.down = down
}

func TestFocusTimerSurvivesRestart(t *testing.T) {
	store := &timerStore{}
	options := Options{AllowOverlap: true, Compat: true, Focus: store}
	first, url, tokens := startWithOptions(t, fixtureRepo{}, options)
	a, _ := joinSocket(t, url, issue(t, tokens, "a"))
	send(t, a, "focus", focusRequest{Action: "start", FocusMinutes: 30, BreakMinutes: 10})
	read(t, a, "focus")
	first.Shutdown()

	running := func(raw json.RawMessage) {
		t.Helper()
		var state focusState
		if err := json.Unmarshal(raw, &state); err != nil || !state.Running || state.FocusSeconds != 1800 || len(state.Participants) != 1 {
			t.Fatalf("restored %+v (%v)", state, err)
		}
	}
	_, url, tokens = startWithOptions(t, fixtureRepo{}, options)
	a, _ = joinSocket(t, url, issue(t, tokens, "a"))
	running(read(t, a, "focus"))

	// Redis fails while a third server opens the room. Starting a timer must not replace the old one.
	store.setDown(true)
	_, url, tokens = startWithOptions(t, fixtureRepo{}, options)
	a, _ = joinSocket(t, url, issue(t, tokens, "a"))
	store.setDown(false)
	send(t, a, "focus", focusRequest{Action: "start"})
	running(read(t, a, "focus"))
}
