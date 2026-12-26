// Package activity keeps the Redis state shared by the API and realtime services.
package activity

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	// FocusTimerTTL stops a forgotten timer from running forever.
	FocusTimerTTL = 12 * time.Hour
	// Weekly leaderboards reset by moving to a new key; old weeks expire on their own.
	leaderboardTTL  = 35 * 24 * time.Hour
	leaderboardSize = 10
)

// FocusTimer is the whole shared Pomodoro state. The current phase follows from
// StartedAt, so no process has to advance it.
type FocusTimer struct {
	StartedAt    time.Time `json:"startedAt"`
	FocusSeconds int       `json:"focusSeconds"`
	BreakSeconds int       `json:"breakSeconds"`
	StartedBy    string    `json:"startedBy"`
	Members      []string  `json:"members"`
}

type FocusScore struct {
	UserID  string
	Seconds int64
}

// WeekStart is the Monday, 00:00 UTC, of the week containing t.
func WeekStart(t time.Time) time.Time {
	day := t.UTC().Truncate(24 * time.Hour)
	return day.AddDate(0, 0, -(int(day.Weekday())+6)%7)
}

func weekKey(spaceID string, t time.Time) string {
	return fmt.Sprintf("focus:week:%s:%s", spaceID, WeekStart(t).Format(time.DateOnly))
}

func timerKey(spaceID string) string { return "focus:timer:" + spaceID }

// Focus keeps shared timers and weekly leaderboards in Redis.
type Focus struct{ Client *redis.Client }

// Timer returns nil when no timer is running.
func (f Focus) Timer(ctx context.Context, spaceID string) (*FocusTimer, error) {
	data, err := f.Client.Get(ctx, timerKey(spaceID)).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var timer FocusTimer
	if err = json.Unmarshal(data, &timer); err != nil {
		return nil, err
	}
	return &timer, nil
}

// SetTimer stores a running timer, or removes it when timer is nil.
func (f Focus) SetTimer(ctx context.Context, spaceID string, timer *FocusTimer) error {
	if timer == nil {
		return f.Client.Del(ctx, timerKey(spaceID)).Err()
	}
	data, err := json.Marshal(timer)
	if err != nil {
		return err
	}
	ttl := time.Until(timer.StartedAt.Add(FocusTimerTTL))
	if ttl <= 0 {
		return f.Client.Del(ctx, timerKey(spaceID)).Err()
	}
	return f.Client.Set(ctx, timerKey(spaceID), data, ttl).Err()
}

func (f Focus) AddScore(ctx context.Context, spaceID, userID string, at time.Time, seconds int) error {
	key := weekKey(spaceID, at)
	_, err := f.Client.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
		pipe.ZIncrBy(ctx, key, float64(seconds), userID)
		pipe.Expire(ctx, key, leaderboardTTL)
		return nil
	})
	return err
}

// Leaderboard returns this week's top focus times, highest first.
func (f Focus) Leaderboard(ctx context.Context, spaceID string, at time.Time) ([]FocusScore, error) {
	rows, err := f.Client.ZRevRangeWithScores(ctx, weekKey(spaceID, at), 0, leaderboardSize-1).Result()
	if err != nil {
		return nil, err
	}
	scores := make([]FocusScore, 0, len(rows))
	for _, row := range rows {
		if id, ok := row.Member.(string); ok {
			scores = append(scores, FocusScore{id, int64(row.Score)})
		}
	}
	return scores, nil
}
