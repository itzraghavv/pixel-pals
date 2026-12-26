//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2/option"
	"github.com/gorilla/websocket"
	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/aihost"
	"github.com/itzraghavv/pixel-pals/backend/internal/auth"
	"github.com/itzraghavv/pixel-pals/backend/internal/realtime"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/redis/go-redis/v9"
)

// The AI host end to end with PostgreSQL history, the Redis budget and a fake
// Messages API. No test calls a real model.
func TestAIHost(t *testing.T) {
	raw := os.Getenv("TEST_REDIS_URL")
	if raw == "" {
		t.Skip("TEST_REDIS_URL is required")
	}
	options, err := redis.ParseURL(raw)
	if err != nil {
		t.Fatal(err)
	}
	redisClient := redis.NewClient(options)
	defer redisClient.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	today := "aihost:calls:" + time.Now().UTC().Format(time.DateOnly)
	clear := func() {
		keys := []string{today}
		for _, user := range []string{"host-owner", "u1", "u2", "u3"} {
			keys = append(keys, "aihost:user:"+user, today+":"+user)
		}
		if err := redisClient.Del(ctx, keys...).Err(); err != nil {
			t.Fatal(err)
		}
	}
	clear()
	defer clear()

	// The budget: a cooldown per person and a shared daily limit.
	budget := activity.HostBudget{Client: redisClient, Daily: 2}
	for _, step := range []struct {
		user string
		want activity.HostClaim
	}{{"u1", activity.HostAllowed}, {"u1", activity.HostTooSoon}, {"u2", activity.HostAllowed}, {"u3", activity.HostSpent}} {
		got, err := budget.Claim(ctx, step.user)
		if err != nil || got != step.want {
			t.Fatalf("%s: %v %v, want %v", step.user, got, err, step.want)
		}
	}
	if ttl := redisClient.TTL(ctx, today).Val(); ttl <= 0 {
		t.Fatalf("the daily count never expires: %v", ttl)
	}
	// A refused claim does not start a cooldown.
	if redisClient.Exists(ctx, "aihost:user:u3").Val() != 0 {
		t.Fatal("a spent budget started a cooldown")
	}
	clear()

	// One person cannot use up everyone's answers.
	budget.Daily = 100
	for i := range activity.HostPersonDaily + 1 {
		want := activity.HostAllowed
		if i == activity.HostPersonDaily {
			want = activity.HostPersonSpent
		}
		if got, err := budget.Claim(ctx, "u1"); err != nil || got != want {
			t.Fatalf("question %d: %v %v, want %v", i+1, got, err, want)
		}
		redisClient.Del(ctx, "aihost:user:u1") // Skip the cooldown.
	}
	if got, err := budget.Claim(ctx, "u2"); err != nil || got != activity.HostAllowed {
		t.Fatalf("someone else: %v %v", got, err)
	}
	clear()

	asked := make(chan string, 4)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		asked <- string(body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-6","stop_reason":"end_turn","content":[{"type":"text","text":"You missed a hello."}],"usage":{"input_tokens":10,"output_tokens":5}}`)
	}))
	defer api.Close()

	repo := store.New(integrationPool(t))
	const owner = "host-owner"
	if err := repo.CreateUser(ctx, db.CreateUserParams{ID: owner, Username: owner, PasswordHash: "fixture", Role: "user"}); err != nil {
		t.Fatal(err)
	}
	tokens := auth.Tokens{Secret: []byte("integration-realtime-secret-at-least-32-bytes")}
	svc := service.Service{Repo: repo, Tokens: tokens}
	id, err := svc.CreateSpace(ctx, owner, service.SpaceInput{Name: "Hosted", Dimensions: "2x2"})
	if err != nil {
		t.Fatal(err)
	}

	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	ws := realtime.NewServer(repo, tokens, realtime.Options{
		AllowOverlap: true,
		Host:         aihost.New("test-key", "", option.WithBaseURL(api.URL)),
		HostBudget:   activity.HostBudget{Client: redisClient, Daily: 5},
	}, log)
	server := httptest.NewServer(ws)
	defer server.Close()
	defer ws.Shutdown()

	token, err := tokens.Issue(owner, "user")
	if err != nil {
		t.Fatal(err)
	}
	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http")+"/ws?spaceId="+id, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(8 * time.Second))
	write := func(kind string, payload any) {
		t.Helper()
		if err := conn.WriteJSON(map[string]any{"type": kind, "payload": payload}); err != nil {
			t.Fatal(err)
		}
	}
	// next returns the host's next message.
	next := func() (channel, text string) {
		t.Helper()
		for {
			var msg struct {
				Type    string
				Payload json.RawMessage
			}
			if err := conn.ReadJSON(&msg); err != nil {
				t.Fatal(err)
			}
			var chat struct{ UserID, Channel, Text string }
			if msg.Type == "chat" && json.Unmarshal(msg.Payload, &chat) == nil && chat.UserID == "ai-host" {
				return chat.Channel, chat.Text
			}
		}
	}

	write("join", map[string]string{"spaceId": id, "token": token})
	if channel, _ := next(); channel != "direct" {
		t.Fatalf("welcome on %s", channel)
	}
	write("chat", map[string]string{"text": "hello from earlier"})
	for {
		history, _, err := svc.Messages(ctx, id, owner, "", 10)
		if err != nil {
			t.Fatal(err)
		}
		if len(history) == 1 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	write("chat", map[string]string{"text": "@host what did I miss?"})
	if channel, text := next(); channel != "space" || text != "You missed a hello." {
		t.Fatalf("reply %s %q", channel, text)
	}
	if body := <-asked; !strings.Contains(body, "hello from earlier") || !strings.Contains(body, "what did I miss?") {
		t.Fatalf("request %s", body)
	}
	// The cooldown stops a second question before it costs anything.
	write("chat", map[string]string{"text": "@host again"})
	if channel, text := next(); channel != "direct" || text == "You missed a hello." {
		t.Fatalf("reply %s %q", channel, text)
	}
	if len(asked) != 0 {
		t.Fatal("the model was called during the cooldown")
	}
}
