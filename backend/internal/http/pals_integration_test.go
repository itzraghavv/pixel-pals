//go:build integration

package httpapi

import (
	"context"
	"os"
	"testing"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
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

func TestPalAdoptionKeepsExperience(t *testing.T) {
	client := testRedis(t)
	repo := store.New(integrationPool(t))
	ctx := context.Background()
	svc := service.Service{Repo: repo}
	if err := repo.CreateUser(ctx, db.CreateUserParams{ID: "pal-owner", Username: "pal-owner", PasswordHash: "fixture", Role: "user"}); err != nil {
		t.Fatal(err)
	}
	if got, err := svc.Pal(ctx, "pal-owner"); err != nil || got != nil {
		t.Fatalf("before adoption: %+v, %v", got, err)
	}
	if _, err := svc.SetPal(ctx, "pal-owner", service.PalInput{Species: "ember", Name: "\u202e"}); err == nil {
		t.Fatal("accepted an invisible name")
	}
	if _, err := svc.SetPal(ctx, "pal-owner", service.PalInput{Species: "ember", Name: " Kit "}); err != nil {
		t.Fatal(err)
	}
	if err := repo.AddPalXP(ctx, db.AddPalXPParams{UserID: "pal-owner", Points: 25}); err != nil {
		t.Fatal(err)
	}
	if err := repo.PetPal(ctx, "pal-owner"); err != nil {
		t.Fatal(err)
	}
	got, err := svc.SetPal(ctx, "pal-owner", service.PalInput{Species: "sprout", Name: "Moss"})
	if err != nil || got.XP != 25 || got.Level != 2 || got.Mood != "happy" || got.Species != "sprout" {
		t.Fatalf("after restyle: %+v, %v", got, err)
	}

	care := activity.Care{Client: client}
	owner := "pal-" + service.ID()
	for i, want := range []bool{true, false} {
		if first, err := care.Claim(ctx, "carer", owner, "pet"); err != nil || first != want {
			t.Fatalf("claim %d = %v, %v", i, first, err)
		}
	}
}
