package realtime

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/aihost"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
)

type fakeHost struct {
	asked   chan aihost.Question
	release chan struct{}
	answer  aihost.Answer
	err     error
}

func (f fakeHost) Answer(ctx context.Context, q aihost.Question) (aihost.Answer, error) {
	f.asked <- q
	select {
	case <-f.release:
		return f.answer, f.err
	case <-ctx.Done():
		return aihost.Answer{}, ctx.Err()
	}
}

type fakeBudget struct {
	claim activity.HostClaim
	err   error
}

func (f fakeBudget) Claim(context.Context, string) (activity.HostClaim, error) { return f.claim, f.err }

type historyRepo struct{ fixtureRepo }

func (historyRepo) ListChatMessages(context.Context, db.ListChatMessagesParams) ([]db.ListChatMessagesRow, error) {
	row := func(user, body string, age time.Duration) db.ListChatMessagesRow {
		return db.ListChatMessagesRow{UserID: user, Username: "player-" + user, Body: body, CreatedAt: pgtype.Timestamptz{Time: time.Now().Add(-age), Valid: true}}
	}
	// Newest first, as PostgreSQL returns them.
	return []db.ListChatMessagesRow{
		row("a", "@host what did I miss?", 0), row("b", "second", time.Hour), row("b", "first", 23*time.Hour), row("b", "too old", 25*time.Hour),
	}, nil
}

func TestHostQuestion(t *testing.T) {
	for in, want := range map[string]string{
		"@host who is here?": "who is here?", "@Host, hi": "hi", "@host": "", "@HOST: icebreaker": "icebreaker", "@host?": "?",
	} {
		if got, ok := hostQuestion(in); !ok || got != want {
			t.Errorf("%q: %q %v", in, got, ok)
		}
	}
	for _, in := range []string{"hello @host", "@hostel", "@host_2 hi", "host", "", "@hos"} {
		if _, ok := hostQuestion(in); ok {
			t.Errorf("%q should not reach the host", in)
		}
	}
}

func say(t *testing.T, conn *websocket.Conn, channel, text string) {
	t.Helper()
	if err := conn.WriteJSON(map[string]any{"type": "chat", "payload": map[string]string{"channel": channel, "text": text}}); err != nil {
		t.Fatal(err)
	}
}

// hostReply reads until the host says something.
func hostReply(t *testing.T, conn *websocket.Conn) chatMessage {
	t.Helper()
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		var msg struct {
			Type    string
			Payload chatMessage
		}
		if err := conn.ReadJSON(&msg); err != nil {
			t.Fatal(err)
		}
		if msg.Type == "chat" && msg.Payload.UserID == hostID {
			return msg.Payload
		}
	}
}

func startHost(t *testing.T, host HostModel, budget HostBudget) (*websocket.Conn, chatMessage) {
	t.Helper()
	s, url, tokens := startWithRepo(t, historyRepo{})
	s.options.Host, s.options.HostBudget = host, budget
	token, err := tokens.Issue("a", "user")
	if err != nil {
		t.Fatal(err)
	}
	conn, _ := joinSocket(t, url, token)
	return conn, hostReply(t, conn)
}

func TestHostAnswers(t *testing.T) {
	model := fakeHost{asked: make(chan aihost.Question, 2), release: make(chan struct{}), answer: aihost.Answer{Text: " Not much.\x00 "}}
	conn, welcome := startHost(t, model, fakeBudget{})
	if welcome.Channel != channelDirect || welcome.To != "a" || !strings.Contains(welcome.Text, "Anthropic") || !strings.HasSuffix(welcome.ID, "-welcome") {
		t.Fatalf("welcome %+v", welcome)
	}

	say(t, conn, channelSpace, "@host what did I miss?")
	question := <-model.asked
	if question.Asker != "player-a" || question.Text != "what did I miss?" || strings.Join(question.Present, ",") != "player-a" {
		t.Fatalf("question %+v", question)
	}
	// Oldest first, nothing over a day old, and without the question repeated.
	if len(question.History) != 2 || question.History[0].Text != "first" || question.History[1].Text != "second" {
		t.Fatalf("history %+v", question.History)
	}
	// The room keeps working while the model thinks, and takes one question at a time.
	say(t, conn, channelSpace, "@host and now?")
	if reply := hostReply(t, conn); reply.Text != hostBusyText || reply.Channel != channelDirect {
		t.Fatalf("busy %+v", reply)
	}
	model.release <- struct{}{}
	if reply := hostReply(t, conn); reply.Text != "Not much." || reply.Channel != channelSpace || reply.Username != hostName {
		t.Fatalf("reply %+v", reply)
	}
	if len(model.asked) != 0 {
		t.Fatal("the model was called twice")
	}
}

func TestHostStaysQuietAndFree(t *testing.T) {
	model := fakeHost{asked: make(chan aihost.Question, 8), release: make(chan struct{})}
	for name, tc := range map[string]struct {
		budget HostBudget
		want   string
	}{
		"too soon":      {fakeBudget{claim: activity.HostTooSoon}, hostTooSoonText},
		"person spent":  {fakeBudget{claim: activity.HostPersonSpent}, hostPersonText},
		"spent":         {fakeBudget{claim: activity.HostSpent}, hostSpentText},
		"budget broken": {fakeBudget{err: errors.New("redis down")}, hostFailedText},
	} {
		t.Run(name, func(t *testing.T) {
			conn, _ := startHost(t, model, tc.budget)
			say(t, conn, channelSpace, "@host hi")
			if reply := hostReply(t, conn); reply.Text != tc.want || reply.Channel != channelDirect {
				t.Fatalf("got %+v", reply)
			}
		})
	}
	if len(model.asked) != 0 {
		t.Fatal("the model was called without budget")
	}
}

func TestHostFailures(t *testing.T) {
	for want, err := range map[string]error{hostRefusedText: aihost.ErrRefused, hostFailedText: errors.New("overloaded")} {
		model := fakeHost{asked: make(chan aihost.Question, 1), release: make(chan struct{}, 1), err: err}
		model.release <- struct{}{}
		conn, _ := startHost(t, model, fakeBudget{})
		say(t, conn, channelSpace, "@host hi")
		if reply := hostReply(t, conn); reply.Text != want || reply.Channel != channelDirect {
			t.Errorf("got %+v, want %q", reply, want)
		}
	}
}

// Private messages never reach the model, and nothing does without a host.
func TestHostOnlyReadsSpaceChat(t *testing.T) {
	model := fakeHost{asked: make(chan aihost.Question, 1), release: make(chan struct{})}
	conn, _ := startHost(t, model, fakeBudget{})
	say(t, conn, channelNearby, "@host secret")
	if err := conn.WriteJSON(map[string]any{"type": "chat", "payload": map[string]string{"channel": channelDirect, "to": "b", "text": "@host private"}}); err != nil {
		t.Fatal(err)
	}
	say(t, conn, channelSpace, "hello")
	say(t, conn, channelSpace, "@host hi")
	if q := <-model.asked; q.Text != "hi" {
		t.Fatalf("asked %q", q.Text)
	}
	// Shutdown (run by cleanup) must cancel the call that is still waiting.
}

func TestNoHostByDefault(t *testing.T) {
	_, url, tokens := startFixture(t)
	token, err := tokens.Issue("a", "user")
	if err != nil {
		t.Fatal(err)
	}
	conn, _ := joinSocket(t, url, token)
	say(t, conn, channelSpace, "@host hi")
	say(t, conn, channelSpace, "after")
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		var msg struct {
			Type    string
			Payload chatMessage
		}
		if err := conn.ReadJSON(&msg); err != nil {
			t.Fatal(err)
		}
		if msg.Type != "chat" {
			continue
		}
		if msg.Payload.UserID == hostID {
			t.Fatalf("the host spoke without a model: %+v", msg.Payload)
		}
		if msg.Payload.Text == "after" {
			return
		}
	}
}
