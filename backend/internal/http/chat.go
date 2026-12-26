package httpapi

import (
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
)

func (s *Server) messages(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	limit := 50
	if raw := query.Get("limit"); raw != "" {
		n, e := strconv.Atoi(raw)
		if e != nil || n < 1 || n > 100 {
			s.fail(w, service.Fail(400, "INVALID_LIMIT", "limit must be between 1 and 100"))
			return
		}
		limit = n
	}
	before := query.Get("before")
	if len(before) > 128 || !utf8.ValidString(before) || strings.ContainsRune(before, 0) {
		s.fail(w, service.Fail(400, "INVALID_CURSOR", "before must be a message ID"))
		return
	}
	rows, more, e := s.Service.Messages(r.Context(), chi.URLParam(r, "id"), user(r).Subject, before, int32(limit))
	if e != nil {
		s.fail(w, e)
		return
	}
	out := make([]any, 0, len(rows))
	for _, m := range rows {
		out = append(out, map[string]any{"id": m.ID, "userId": m.UserID, "username": m.Username, "text": m.Body, "ts": m.CreatedAt.Time.UTC()})
	}
	s.json(w, 200, map[string]any{"messages": out, "hasMore": more})
}
