package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/itzraghavv/pixel-pals/backend/internal/auth"
	"github.com/itzraghavv/pixel-pals/backend/internal/platform"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/storage"
	"github.com/itzraghavv/pixel-pals/backend/internal/store"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/itzraghavv/pixel-pals/backend/migrations"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"os"
	"time"
)

func main() {
	if e := run(); e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
}
func run() error {
	if len(os.Args) < 2 {
		return fmt.Errorf("usage: palsctl migrate|seed|promote-admin <username>|init-storage")
	}
	if os.Args[1] == "init-storage" {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		return storage.Init(ctx, platform.LoadStorage())
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return fmt.Errorf("DATABASE_URL is required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if os.Args[1] == "migrate" {
		conn, e := sql.Open("pgx", dsn)
		if e != nil {
			return e
		}
		defer conn.Close()
		goose.SetBaseFS(migrations.Files)
		if e = goose.SetDialect("postgres"); e != nil {
			return e
		}
		return goose.UpContext(ctx, conn, ".")
	}
	pool, e := pgxpool.New(ctx, dsn)
	if e != nil {
		return e
	}
	defer pool.Close()
	switch os.Args[1] {
	case "promote-admin":
		if len(os.Args) != 3 {
			return fmt.Errorf("usage: palsctl promote-admin <username>")
		}
		tag, e := pool.Exec(ctx, "UPDATE users SET role='admin' WHERE username=$1", os.Args[2])
		if e == nil && tag.RowsAffected() == 0 {
			return fmt.Errorf("user not found")
		}
		return e
	case "seed":
		return seed(ctx, store.New(pool))
	default:
		return fmt.Errorf("unknown command %q", os.Args[1])
	}
}
func seed(ctx context.Context, repo *store.Postgres) error {
	password := os.Getenv("SEED_PASSWORD")
	if len(password) < 8 {
		return fmt.Errorf("SEED_PASSWORD (at least 8 characters) is required")
	}
	hash, e := auth.Hash(password)
	if e != nil {
		return e
	}
	var data seedData
	if e = json.Unmarshal(seedJSON, &data); e != nil {
		return e
	}
	return repo.Transaction(ctx, func(q db.Querier) error {
		// A transaction and stable IDs make repeated local seeding safe.
		for _, a := range data.Avatars {
			_, e := q.GetAvatar(ctx, a.ID)
			if e = createMissing(e, func() error {
				return q.CreateAvatar(ctx, db.CreateAvatarParams{ID: a.ID, Name: a.Name, ImageUrl: a.ImageURL})
			}); e != nil {
				return e
			}
		}
		for _, el := range data.Elements {
			_, e := q.GetElement(ctx, el.ID)
			if e = createMissing(e, func() error {
				return q.CreateElement(ctx, db.CreateElementParams{ID: el.ID, Width: el.Width, Height: el.Height, Static: el.Static, ImageUrl: el.ImageURL})
			}); e != nil {
				return e
			}
		}
		for _, m := range data.Maps {
			_, e := q.GetMap(ctx, m.ID)
			if e = createMissing(e, func() error { return seedMap(ctx, q, m) }); e != nil {
				return e
			}
		}
		for _, u := range []struct{ id, name, role string }{{"seed-admin", "demo-admin", "admin"}, {"seed-user", "demo-user", "user"}} {
			_, e := q.UserByUsername(ctx, u.name)
			if e = createMissing(e, func() error {
				return q.CreateUser(ctx, db.CreateUserParams{ID: u.id, Username: u.name, PasswordHash: hash, Role: u.role})
			}); e != nil {
				return e
			}
		}
		return nil
	})
}

// createMissing calls create only when the lookup that returned err found nothing.
func createMissing(err error, create func() error) error {
	if service.Missing(err) {
		return create()
	}
	return err
}
