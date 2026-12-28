//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/redis/go-redis/v9"
)

func TestReplayStreamAndSetting(t *testing.T) {
	client := testRedis(t)
	repo := store.New(integrationPool(t))
	ctx := context.Background()
	svc := service.Service{Repo: repo}
	for _, id := range []string{"replay-owner", "replay-other"} {
		if err := repo.CreateUser(ctx, db.CreateUserParams{ID: id, Username: id, PasswordHash: "fixture", Role: "user"}); err != nil {
			t.Fatal(err)
		}
	}
	space, err := svc.CreateSpace(ctx, "replay-owner", service.SpaceInput{Name: "Studio", Dimensions: "4x4"})
	if err != nil {
		t.Fatal(err)
	}
	if on, err := svc.ReplayEnabled(ctx, space, "replay-owner"); err != nil || on {
		t.Fatalf("a new space records: %v, %v", on, err)
	}
	if err := svc.SetReplay(ctx, space, "replay-other", true); err == nil {
		t.Fatal("a stranger switched recording on")
	}
	if err := svc.SetReplay(ctx, space, "replay-owner", true); err != nil {
		t.Fatal(err)
	}
	if on, err := svc.ReplayEnabled(ctx, space, "replay-owner"); err != nil || !on {
		t.Fatalf("enabled = %v, %v", on, err)
	}

	replay := activity.Replay{Client: client}
	now := time.Now().UnixMilli()
	for i, kind := range []string{"snapshot", "join", "leave"} {
		event := activity.ReplayEvent{Type: kind, Time: now + int64(i), User: &activity.ReplayUser{UserID: "replay-owner"}}
		if err := replay.Append(ctx, space, event); err != nil {
			t.Fatal(err)
		}
	}
	first, err := replay.Read(ctx, space, "", 2)
	if err != nil || len(first) != 2 || first[0].Type != "snapshot" || first[1].User.UserID != "replay-owner" {
		t.Fatalf("first page = %+v, %v", first, err)
	}
	rest, err := replay.Read(ctx, space, first[1].ID, 2)
	if err != nil || len(rest) != 1 || rest[0].Type != "leave" {
		t.Fatalf("second page = %+v, %v", rest, err)
	}
	// A stream nobody writes to keeps old events, but reading must not return them.
	old := time.Now().Add(-30 * time.Hour).UnixMilli()
	idle := client.XAdd(ctx, &redis.XAddArgs{Stream: "replay:idle", ID: fmt.Sprintf("%d-0", old), Values: []any{"e", `{"type":"chat"}`}})
	if idle.Err() != nil {
		t.Fatal(idle.Err())
	}
	defer client.Del(ctx, "replay:idle")
	if stale, err := replay.Read(ctx, "idle", fmt.Sprintf("%d-0", old-1), 10); err != nil || len(stale) != 0 {
		t.Fatalf("read past the retention: %+v, %v", stale, err)
	}
	if err := replay.Delete(ctx, space); err != nil {
		t.Fatal(err)
	}
	if gone, err := replay.Read(ctx, space, "", 10); err != nil || len(gone) != 0 {
		t.Fatalf("after delete = %+v, %v", gone, err)
	}
}

func TestReplayOutlivesSwitchingOff(t *testing.T) {
	s := testServer()
	s.Service.Repo = store.New(integrationPool(t))
	replay := activity.Replay{Client: testRedis(t)}
	s.Replay = replay
	handler := s.Router()
	request := func(method, path, body, token string, want int) map[string]any {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s want %d got %d: %s", method, path, want, w.Code, w.Body)
		}
		var out map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	signIn := func(name string) string {
		body := fmt.Sprintf(`{"username":%q,"password":"password123"}`, name)
		request("POST", "/api/v1/sign-up", body, "", 200)
		return request("POST", "/api/v1/sign-in", body, "", 200)["token"].(string)
	}
	owner, member := signIn("rec-owner"), signIn("rec-member")
	id := request("POST", "/api/v1/space", `{"name":"Studio","dimensions":"4x4"}`, owner, 200)["spaceId"].(string)
	path := "/api/v1/space/" + id
	ctx := context.Background()
	t.Cleanup(func() { _ = replay.Delete(ctx, id) })
	invite := request("POST", path+"/invites", "", owner, 200)["token"].(string)
	request("POST", "/api/v1/invites/"+invite+"/accept", "", member, 200)

	watch := func(enabled bool, count int) {
		t.Helper()
		got := request("GET", path+"/replay", "", member, 200)
		if got["enabled"] != enabled || len(got["events"].([]any)) != count {
			t.Fatalf("want enabled %v with %d events, got %v", enabled, count, got)
		}
		if kept := request("GET", path, "", member, 200)["replayKept"]; kept != (count > 0) {
			t.Fatalf("replayKept = %v with %d events", kept, count)
		}
	}
	request("PUT", path+"/replay", `{"enabled":true}`, owner, 200)
	watch(true, 0)
	if err := replay.Append(ctx, id, activity.ReplayEvent{Type: "chat", Text: "hi"}); err != nil {
		t.Fatal(err)
	}
	request("PUT", path+"/replay", `{"enabled":false}`, owner, 200)
	watch(false, 1)
	// Nothing is written while replay is off, so the recording must expire by itself.
	if left := replay.Client.TTL(ctx, "replay:"+id).Val(); left <= 0 || left > activity.ReplayRetention {
		t.Fatalf("the recording expires in %v", left)
	}
	request("PUT", path+"/replay", `{"enabled":true}`, owner, 200)
	watch(true, 1)

	request("DELETE", path+"/replay", "", member, 403)
	watch(true, 1)
	request("DELETE", path+"/replay", "", owner, 200)
	watch(true, 0)
	request("DELETE", "/api/v1/space/missing/replay", "", owner, 404)
}
