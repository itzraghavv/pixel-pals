package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/aihost"
	"github.com/itzraghavv/pixel-pals/backend/internal/auth"
	"github.com/itzraghavv/pixel-pals/backend/internal/platform"
	"github.com/itzraghavv/pixel-pals/backend/internal/realtime"
	"github.com/itzraghavv/pixel-pals/backend/internal/store"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("realtime stopped", "error", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	c, err := platform.LoadRealtime()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	startup, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	pool, err := pgxpool.New(startup, c.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err = pool.Ping(startup); err != nil {
		return err
	}

	redisOptions, err := redis.ParseURL(c.RedisURL)
	if err != nil {
		return err
	}
	redisOptions.DialTimeout = 2 * time.Second
	redisOptions.ReadTimeout = 2 * time.Second
	redisOptions.WriteTimeout = 2 * time.Second
	redisClient := redis.NewClient(redisOptions)
	defer redisClient.Close()
	subscription := redisClient.Subscribe(startup, platform.SpaceUpdatesChannel)
	defer subscription.Close()
	if _, err = subscription.Receive(startup); err != nil {
		return err
	}

	options := realtime.Options{
		Origins: c.Origins, Compat: c.Compat, AllowOverlap: c.AllowOverlap, ProximityRadius: c.ProximityRadius,
		Focus:  activity.Focus{Client: redisClient},
		Care:   activity.Care{Client: redisClient},
		Replay: activity.Replay{Client: redisClient},
		Desks:  store.New(pool),
	}
	if c.HostKey != "" {
		host := aihost.New(c.HostKey, c.HostModel)
		options.Host, options.HostBudget = host, activity.HostBudget{Client: redisClient, Daily: c.HostDailyLimit}
		log.Info("AI host on", "model", host.Model(), "daily_limit", c.HostDailyLimit)
	}
	ws := realtime.NewServer(store.New(pool), auth.Tokens{Secret: []byte(c.JWTSecret)}, options, log)
	updatesDone := make(chan struct{})
	go func() {
		defer close(updatesDone)
		ws.WatchSpaceUpdates(subscription)
	}()

	mux := http.NewServeMux()
	mux.Handle("GET /ws", ws)
	mux.Handle("GET /metrics", ws.Metrics())
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := pool.Ping(ctx); err != nil {
			http.Error(w, "Database unavailable", http.StatusServiceUnavailable)
			return
		}
		if err := redisClient.Ping(ctx).Err(); err != nil {
			http.Error(w, "Redis unavailable", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
	})
	server := &http.Server{
		Addr: ":" + c.Port, Handler: mux, ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 10 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second,
	}
	result := make(chan error, 1)
	go func() {
		log.Info("realtime listening", "port", c.Port)
		result <- server.ListenAndServe()
	}()

	select {
	case err = <-result:
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err = server.Shutdown(shutdown)
		if err != nil {
			_ = server.Close()
		}
	}
	ws.Shutdown()
	<-updatesDone
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
