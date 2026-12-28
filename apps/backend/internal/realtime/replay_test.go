package realtime

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
)

func recordedRoom() (*focusRoom, *[]activity.ReplayEvent) {
	f := newFocusRoom()
	events := &[]activity.ReplayEvent{}
	f.replay.append = func(e activity.ReplayEvent) { *events = append(*events, e) }
	return f, events
}

func types(events []activity.ReplayEvent) []string {
	out := []string{}
	for _, e := range events {
		out = append(out, e.Type)
	}
	return out
}

func TestReplayRecordsNothingUntilSwitchedOn(t *testing.T) {
	f, events := recordedRoom()
	ada := f.enter(t, "ada")
	f.chat(ada, chatRequest{Text: "hi", Channel: channelSpace})
	f.leave(ada)
	if len(*events) != 0 {
		t.Fatalf("recorded %v", types(*events))
	}
}

func TestReplayLeavesOutPrivateAreas(t *testing.T) {
	f, events := recordedRoom()
	ada := f.enter(t, "ada")
	player := f.players["ada"]
	player.position = point{0, 0}
	f.players["ada"] = player
	f.grid.areas = map[point]string{{2, 0}: "quiet", {3, 0}: "quiet"}
	f.setRecording(true)
	f.snapshot()
	f.move(ada, point{1, 0})
	f.move(ada, point{2, 0}) // In: a leave.
	f.move(ada, point{3, 0}) // Inside: nothing.
	f.snapshot()
	f.chat(ada, chatRequest{Text: "psst", Channel: channelNearby})
	f.move(ada, point{2, 0})
	f.move(ada, point{1, 0}) // Out: a join.
	f.leave(ada)
	want := []string{"snapshot", "move", "leave", "snapshot", "join", "leave"}
	if got := types(*events); !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	if len((*events)[3].Users) != 0 {
		t.Fatal("a snapshot showed someone in a private area")
	}
}

func TestReplayKeepsTheRecordingWhenSwitchedOff(t *testing.T) {
	f, events := recordedRoom()
	erased := 0
	f.replay.erase = func() { erased++ }
	ada := f.enter(t, "ada")
	f.setRecording(true)
	f.wait(61)
	f.tickReplay()
	f.tickReplay() // Too soon for another.
	f.setRecording(false)
	f.chat(ada, chatRequest{Text: "off the record", Channel: channelSpace})
	if erased != 0 || !slices.Equal(types(*events), []string{"snapshot", "snapshot"}) {
		t.Fatalf("erased %d, events %v", erased, types(*events))
	}
	// The last one is empty, so a replay does not show people standing there afterwards.
	if len((*events)[0].Users) != 1 || len((*events)[1].Users) != 0 {
		t.Fatalf("recorded %+v", *events)
	}
}

func TestSwitchingOffAnEmptyRoomRecordsNothing(t *testing.T) {
	f, events := recordedRoom()
	f.setRecording(true)
	f.setRecording(false) // Writing would restart the recording's 24 hours.
	if len(*events) != 0 {
		t.Fatalf("recorded %v", types(*events))
	}
}

func TestReplayRecordsOnlySpaceChat(t *testing.T) {
	f, events := recordedRoom()
	ada := f.enter(t, "ada")
	f.enter(t, "bob")
	f.setRecording(true)
	for _, request := range []chatRequest{
		{Text: "everyone", Channel: channelSpace},
		{Text: "close by", Channel: channelNearby},
		{Text: "just bob", Channel: channelDirect, To: "bob"},
	} {
		f.chat(ada, request)
	}
	if len(*events) != 1 || (*events)[0].Text != "everyone" {
		t.Fatalf("recorded %+v", *events)
	}
}

func TestReplayHidesSomeoneWhoRejoinsInPrivate(t *testing.T) {
	f, events := recordedRoom()
	f.enter(t, "ada")
	f.setRecording(true)
	f.snapshot()
	f.grid.areas = map[point]string{}
	for x := range f.grid.width {
		for y := range f.grid.height {
			f.grid.areas[point{x, y}] = "quiet"
		}
	}
	player := f.players["ada"]
	f.grid.areas[player.position] = ""
	f.grid.blocked[player.position.Y*f.grid.width+player.position.X] = true // So she lands elsewhere.
	f.enter(t, "ada")
	if got := types(*events); !slices.Equal(got, []string{"snapshot", "leave"}) {
		t.Fatalf("got %v", got)
	}
}

// slowReplay never finishes writing.
type slowReplay struct{}

func (slowReplay) Append(ctx context.Context, _ string, _ activity.ReplayEvent) error {
	<-ctx.Done()
	return ctx.Err()
}
func (slowReplay) Delete(context.Context, string) error { return nil }

func TestStalledRecordingKeepsOtherWrites(t *testing.T) {
	s, _, _ := startWithOptions(t, fixtureRepo{}, Options{Replay: slowReplay{}})
	r := newRoom()
	s.bindReplay(r, "busy")
	r.replay.on = true
	for range taskQueueSize + 10 {
		r.record(activity.ReplayEvent{Type: "move"})
	}
	done := make(chan struct{})
	s.later(func(context.Context) error { close(done); return nil })
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("recording held up another space's writes")
	}
	s.recordings.cancel() // Do not wait for the stalled queue.
}
