package httpapi

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
)

func (s *Server) focus(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	stats, ranks, e := s.Service.Focus(r.Context(), chi.URLParam(r, "id"), user(r).Subject, now, s.Leaderboard)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]any{"me": stats, "leaderboard": ranks, "weekStart": activity.WeekStart(now).Format(time.DateOnly)})
}
