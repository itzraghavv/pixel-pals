package activity

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	// ReplayRetention is how far back a space can be replayed.
	ReplayRetention = 24 * time.Hour
	// replayMaxEvents bounds a busy space's memory; the oldest events go first.
	replayMaxEvents = 20_000
)

type ReplayUser struct {
	UserID    string `json:"userId"`
	Username  string `json:"username,omitempty"`
	AvatarURL string `json:"avatarUrl,omitempty"`
	X         int    `json:"x"`
	Y         int    `json:"y"`
	Dir       string `json:"dir,omitempty"`
}

// ReplayEvent is one recorded moment. A snapshot replaces everyone present; join and
// move carry one user, leave only their ID, and chat the sender and text.
type ReplayEvent struct {
	Type  string       `json:"type"`
	Time  int64        `json:"t"` // Unix milliseconds.
	User  *ReplayUser  `json:"user,omitempty"`
	Users []ReplayUser `json:"users,omitempty"`
	Text  string       `json:"text,omitempty"`
}

type StoredReplayEvent struct {
	ID string `json:"id"`
	ReplayEvent
}

func replayKey(spaceID string) string { return "replay:" + spaceID }

// Replay keeps each recorded space's recent events in a Redis stream.
type Replay struct{ Client *redis.Client }

func (r Replay) Append(ctx context.Context, spaceID string, event ReplayEvent) error {
	data, err := json.Marshal(event)
	if err != nil {
		return err
	}
	key := replayKey(spaceID)
	oldest := strconv.FormatInt(time.Now().Add(-ReplayRetention).UnixMilli(), 10)
	_, err = r.Client.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
		pipe.XAdd(ctx, &redis.XAddArgs{Stream: key, MaxLen: replayMaxEvents, Approx: true, Values: []any{"e", data}})
		pipe.XTrimMinID(ctx, key, oldest)
		pipe.Expire(ctx, key, ReplayRetention)
		return nil
	})
	return err
}

// Read returns up to limit events after the given ID, oldest first.
func (r Replay) Read(ctx context.Context, spaceID, after string, limit int64) ([]StoredReplayEvent, error) {
	// An idle stream is not trimmed by writes, so apply the retention here too.
	oldest := time.Now().Add(-ReplayRetention).UnixMilli()
	start := strconv.FormatInt(oldest, 10)
	written, _, _ := strings.Cut(after, "-")
	if at, err := strconv.ParseInt(written, 10, 64); err == nil && at >= oldest {
		start = "(" + after
	}
	rows, err := r.Client.XRangeN(ctx, replayKey(spaceID), start, "+", limit).Result()
	if err != nil {
		return nil, err
	}
	events := make([]StoredReplayEvent, 0, len(rows))
	for _, row := range rows {
		data, _ := row.Values["e"].(string)
		event := StoredReplayEvent{ID: row.ID}
		if err := json.Unmarshal([]byte(data), &event.ReplayEvent); err != nil {
			return nil, err
		}
		events = append(events, event)
	}
	return events, nil
}

// Kept reports whether a space still has a recording. Each write restarts the stream's
// expiry, so it is gone once its newest event is past the retention.
func (r Replay) Kept(ctx context.Context, spaceID string) (bool, error) {
	n, err := r.Client.Exists(ctx, replayKey(spaceID)).Result()
	return n > 0, err
}

func (r Replay) Delete(ctx context.Context, spaceID string) error {
	return r.Client.Del(ctx, replayKey(spaceID)).Err()
}
