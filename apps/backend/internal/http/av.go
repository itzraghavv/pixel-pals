package httpapi

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
)

func (s *Server) avToken(w http.ResponseWriter, r *http.Request) {
	spaceID, userID := chi.URLParam(r, "id"), user(r).Subject
	name, e := s.Service.AVMember(r.Context(), spaceID, userID)
	if e != nil {
		s.fail(w, e)
		return
	}
	if s.AV == nil {
		s.fail(w, service.Fail(503, "AV_DISABLED", "Voice and video are not set up on this server"))
		return
	}
	token, e := s.AV.Token(spaceID, userID, name, time.Now())
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"url": s.AV.URL, "token": token})
}
