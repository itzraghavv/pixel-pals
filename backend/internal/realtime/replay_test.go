package realtime

import (
	"slices"
	"testing"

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

func TestReplayErasesWhenSwitchedOff(t *testing.T) {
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
	if erased != 1 || !slices.Equal(types(*events), []string{"snapshot"}) {
		t.Fatalf("erased %d, events %v", erased, types(*events))
	}
}
