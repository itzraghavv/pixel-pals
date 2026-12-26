//go:build integration

package httpapi

import (
	"context"
	"fmt"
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
