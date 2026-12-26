package realtime

import (
	"testing"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

func TestEmoteAllowsOnlyTheSet(t *testing.T) {
	for _, emoji := range emotes {
		if !(emoteRequest{emoji}).valid() {
			t.Errorf("%q refused", emoji)
		}
	}
	for _, emoji := range []string{"", "hello", "👋👋", "🍕"} {
		if (emoteRequest{emoji}).valid() {
			t.Errorf("%q accepted", emoji)
		}
	}
}

func TestEmoteReachesEveryoneFromTheCurrentSession(t *testing.T) {
	r := newRoom(false)
	r.grid, _ = newGrid(db.Space{Width: 3, Height: 1}, nil)
	a, b, stale := newClient(), newClient(), newClient()
	a.UserID, b.UserID, stale.UserID = "a", "b", "a"
	r.players[a.UserID] = participant{client: a}
	r.players[b.UserID] = participant{client: b}

	r.emote(stale, emoteRequest{"👋"})
	r.emote(a, emoteRequest{"🎉"})

	for _, c := range []*client{a, b} {
		got := <-c.out
		payload, _ := got.Payload.(map[string]string)
		if got.Type != "emote" || payload["userId"] != "a" || payload["emoji"] != "🎉" {
			t.Fatalf("got %+v", got.message)
		}
		if len(c.out) != 0 {
			t.Fatalf("unexpected message: %v", <-c.out)
		}
	}
}
