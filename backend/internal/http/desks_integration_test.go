//go:build integration

package httpapi

import (
	"context"
	"testing"

	"github.com/itzraghavv/pixel-pals/backend/internal/store"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

func TestDesksKeepTheirDocument(t *testing.T) {
	ctx := context.Background()
	pool := integrationPool(t)
	repo := store.New(pool)
	for _, statement := range []string{
		`INSERT INTO users (id, username, password_hash, role) VALUES ('desk-owner', 'desk-owner', 'x', 'user')`,
		`INSERT INTO spaces (id, name, width, height, creator_id) VALUES ('desk-space', 'Studio', 5, 5, 'desk-owner')`,
	} {
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := repo.CreateDesk(ctx, db.CreateDeskParams{ID: "d1", SpaceID: "desk-space", X: 1, Y: 2}); err != nil {
		t.Fatal(err)
	}
	updates := [][]byte{{0, 1, 2}, {255}}
	if err := repo.SaveDesk(ctx, db.SaveDeskParams{ID: "d1", Updates: updates}); err != nil {
		t.Fatal(err)
	}
	desks, err := repo.ListDesks(ctx, "desk-space")
	if err != nil || len(desks) != 1 || desks[0].X != 1 || desks[0].Y != 2 ||
		len(desks[0].Updates) != 2 || string(desks[0].Updates[0]) != "\x00\x01\x02" {
		t.Fatalf("loaded %+v, %v", desks, err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM spaces WHERE id = 'desk-space'`); err != nil {
		t.Fatal(err)
	}
	if desks, err = repo.ListDesks(ctx, "desk-space"); err != nil || len(desks) != 0 {
		t.Fatalf("desks outlived their space: %+v, %v", desks, err)
	}
}
