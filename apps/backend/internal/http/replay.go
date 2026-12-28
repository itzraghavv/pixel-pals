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
	Kept(ctx context.Context, spaceID string) (bool, error)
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
	if s.Replay != nil {
		if events, e = s.Replay.Read(r.Context(), id, after, int64(limit)); e != nil {
			s.fail(w, e)
			return
		}
	}
	s.json(w, 200, map[string]any{"enabled": enabled, "events": events, "hasMore": len(events) == limit})
}

// replayKept tells members whether there is a recording to watch, even while replay is off.
func (s *Server) replayKept(ctx context.Context, spaceID string) bool {
	if s.Replay == nil {
		return false
	}
	kept, e := s.Replay.Kept(ctx, spaceID)
	if e != nil {
		// The space itself still works without this.
		s.Logger.Warn("could not look for a recording", "space_id", spaceID, "error", e)
	}
	return kept
}

// setReplay only starts or stops recording. What was recorded stays until it expires or
// the owner deletes it.
func (s *Server) setReplay(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Enabled *bool `json:"enabled" validate:"required"`
	}
	if !s.decode(w, r, &in) {
		return
	}
	if e := s.Service.SetReplay(r.Context(), chi.URLParam(r, "id"), user(r).Subject, *in.Enabled); e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]bool{"enabled": *in.Enabled})
}

func (s *Server) deleteReplay(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	e := s.Service.DeleteReplay(r.Context(), id, user(r).Subject, func(ctx context.Context) error {
		if s.Replay == nil {
			return nil
		}
		return s.Replay.Delete(ctx, id)
	})
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"message": "Recording deleted"})
}
