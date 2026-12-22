package realtime

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

func TestChatNormalize(t *testing.T) {
	for _, tc := range []struct {
		in   chatRequest
		want string
		ok   bool
	}{
		{chatRequest{Text: " a\x00b\u202e\nc "}, "ab\nc", true},
		{chatRequest{Text: "<script>&"}, "<script>&", true},
		{chatRequest{Text: strings.Repeat("é", 500)}, strings.Repeat("é", 500), true},
		{chatRequest{Text: strings.Repeat("x", 501)}, "", false},
		{chatRequest{Text: "\x00 \t"}, "", false},
		{chatRequest{Text: "x", Channel: "other"}, "", false},
		{chatRequest{Text: "x", Channel: channelDirect}, "", false},
	} {
		ok := tc.in.normalize()
		if ok != tc.ok || ok && tc.in.Text != tc.want {
			t.Errorf("%+v: ok = %v", tc.in, ok)
		}
	}
}

func TestChatChannels(t *testing.T) {
	r := newRoom(false)
	saved := []chatMessage{}
	r.saveChat = func(m chatMessage) { saved = append(saved, m) }
	clients := map[string]*client{}
	for _, id := range []string{"a", "b", "far"} {
		c := newClient()
		c.UserID = id
		clients[id] = c
		r.players[id] = participant{client: c}
	}
	near := r.players["a"]
	near.proximity.Peers = []string{"b"}
	r.players["a"] = near

	for _, tc := range []struct {
		in   chatRequest
		want string // recipients of the chat message
	}{
		{chatRequest{Text: "x", Channel: channelNearby}, "a,b"},
		{chatRequest{Text: "x", Channel: channelDirect, To: "far"}, "a,far"},
		{chatRequest{Text: "x", Channel: channelSpace}, "a,b,far"},
		{chatRequest{Text: "x", Channel: channelDirect, To: "gone"}, ""},
	} {
		r.chat(clients["a"], tc.in)
		var got []string
		for _, id := range []string{"a", "b", "far"} {
			select {
			case msg := <-clients[id].out:
				if msg.Type == "chat" {
					got = append(got, id)
				} else if msg.Type != "error" || id != "a" {
					t.Fatalf("%s got %s", id, msg.Type)
				}
			default:
			}
		}
		if strings.Join(got, ",") != tc.want {
			t.Errorf("%+v reached %v, want %s", tc.in, got, tc.want)
		}
	}
	if len(saved) != 1 || saved[0].Channel != channelSpace {
		t.Fatalf("only space chat belongs in history: %+v", saved)
	}
}

type slowChatRepo struct {
	fixtureRepo
	release chan struct{}
	saved   chan string
}

func (r slowChatRepo) CreateChatMessage(ctx context.Context, p db.CreateChatMessageParams) error {
	select {
	case <-r.release:
		r.saved <- p.ID
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// A slow database must not delay live chat, and shutdown must flush what is queued.
func TestChatHistoryDrainsOnShutdown(t *testing.T) {
	repo := slowChatRepo{release: make(chan struct{}), saved: make(chan string, 3)}
	s, url, tokens := startWithRepo(t, repo)
	c, _ := joinSocket(t, url, issue(t, tokens, "a"))
	var ids []string
	for range 3 {
		send(t, c, "chat", map[string]string{"text": "hello"})
		var m chatMessage
		if err := json.Unmarshal(read(t, c, "chat"), &m); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, m.ID)
	}
	close(repo.release)
	s.Shutdown()
	for _, id := range ids {
		select {
		case got := <-repo.saved:
			if got != id {
				t.Fatalf("saved %s, want %s", got, id)
			}
		default:
			t.Fatal("queued message lost on shutdown")
		}
	}
}
