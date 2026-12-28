//go:build integration

package httpapi

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/redis/go-redis/v9"
)

func testRedis(t *testing.T) *redis.Client {
	t.Helper()
	raw := os.Getenv("TEST_REDIS_URL")
	if raw == "" {
		t.Skip("TEST_REDIS_URL is required")
	}
	options, err := redis.ParseURL(raw)
	if err != nil {
		t.Fatal(err)
	}
	client := redis.NewClient(options)
	t.Cleanup(func() { _ = client.Close() })
	return client
}

func TestFocusRecordsAndLeaderboard(t *testing.T) {
	client := testRedis(t)
	repo := store.New(integrationPool(t))
	ctx := context.Background()
	svc := service.Service{Repo: repo}
	for _, id := range []string{"focus-owner", "focus-other"} {
		if err := repo.CreateUser(ctx, db.CreateUserParams{ID: id, Username: id, PasswordHash: "fixture", Role: "user"}); err != nil {
			t.Fatal(err)
		}
	}
	space, err := svc.CreateSpace(ctx, "focus-owner", service.SpaceInput{Name: "Study", Dimensions: "4x4"})
	if err != nil {
		t.Fatal(err)
	}

	focus := activity.Focus{Client: client}
	now := time.Now().UTC()
	today := pgtype.Date{Time: now.Truncate(24 * time.Hour), Valid: true}
	for _, seconds := range []int32{200, 150} {
		if err := repo.AddFocusSeconds(ctx, db.AddFocusSecondsParams{UserID: "focus-owner", Day: today, Seconds: seconds}); err != nil {
			t.Fatal(err)
		}
	}
	for id, seconds := range map[string]int{"focus-owner": 350, "focus-other": 900} {
		if err := focus.AddScore(ctx, space, id, now, seconds); err != nil {
			t.Fatal(err)
		}
	}
	stats, ranks, err := svc.Focus(ctx, space, "focus-owner", now, focus.Leaderboard)
	if err != nil {
		t.Fatal(err)
	}
	if stats != (service.FocusStats{TodaySeconds: 350, TotalSeconds: 350, StreakDays: 1}) {
		t.Fatalf("stats = %+v", stats)
	}
	if len(ranks) != 2 || ranks[0].Username != "focus-other" || ranks[1].Seconds != 350 {
		t.Fatalf("ranks = %+v", ranks)
	}
	if _, _, err := svc.Focus(ctx, space, "focus-other", now, focus.Leaderboard); err == nil {
		t.Fatal("a non-member read the leaderboard")
	}

	timer := &activity.FocusTimer{StartedAt: now.Truncate(time.Second), FocusSeconds: 60, BreakSeconds: 30, StartedBy: "focus-owner", Members: []string{"focus-owner"}}
	if err := focus.SetTimer(ctx, space, timer); err != nil {
		t.Fatal(err)
	}
	loaded, err := focus.Timer(ctx, space)
	if err != nil || loaded == nil || !loaded.StartedAt.Equal(timer.StartedAt) || len(loaded.Members) != 1 {
		t.Fatalf("timer = %+v, %v", loaded, err)
	}
	if err := focus.SetTimer(ctx, space, nil); err != nil {
		t.Fatal(err)
	}
	if loaded, err = focus.Timer(ctx, space); err != nil || loaded != nil {
		t.Fatalf("stopped timer = %+v, %v", loaded, err)
	}
}
