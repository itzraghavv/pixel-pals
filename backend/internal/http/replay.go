package httpapi

import (
	"context"
	"net/http"
	"regexp"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
)

type ReplayStore interface {
	Read(ctx context.Context, spaceID, after string, limit int64) ([]activity.StoredReplayEvent, error)
	Delete(ctx context.Context, spaceID string) error
}

var streamID = regexp.MustCompile(`^\d{1,19}-\d{1,19}$`)

const replayPage = 2000

func (s *Server) replay(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	limit := replayPage
	if raw := query.Get("limit"); raw != "" {
		n, e := strconv.Atoi(raw)
		if e != nil || n < 1 || n > replayPage {
			s.fail(w, service.Fail(400, "INVALID_LIMIT", "limit must be between 1 and 2000"))
			return
		}
		limit = n
	}
	after := query.Get("after")
	if after != "" && !streamID.MatchString(after) {
		s.fail(w, service.Fail(400, "INVALID_CURSOR", "after must be an event ID"))
		return
	}
	id := chi.URLParam(r, "id")
	enabled, e := s.Service.ReplayEnabled(r.Context(), id, user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	events := []activity.StoredReplayEvent{}
	if enabled && s.Replay != nil {
		if events, e = s.Replay.Read(r.Context(), id, after, int64(limit)); e != nil {
			s.fail(w, e)
			return
		}
	}
	s.json(w, 200, map[string]any{"enabled": enabled, "events": events, "hasMore": len(events) == limit})
}

func (s *Server) setReplay(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Enabled *bool `json:"enabled" validate:"required"`
	}
	if !s.decode(w, r, &in) {
		return
	}
	id := chi.URLParam(r, "id")
	was, e := s.Service.ReplayEnabled(r.Context(), id, user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	if e := s.Service.SetReplay(r.Context(), id, user(r).Subject, *in.Enabled); e != nil {
		s.fail(w, e)
		return
	}
	// Switching off erases what was recorded, even if no realtime room is running. Switching on
	// does too, in case an earlier erase failed.
	if (!*in.Enabled || !was) && s.Replay != nil {
		if e := s.Replay.Delete(r.Context(), id); e != nil {
			s.fail(w, e)
			return
		}
	}
	s.json(w, 200, map[string]bool{"enabled": *in.Enabled})
}
