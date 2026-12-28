package httpapi

import (
	"net/http"

	"github.com/itzraghavv/pixel-pals/backend/internal/service"
)

func (s *Server) pal(w http.ResponseWriter, r *http.Request) {
	profile, e := s.Service.Pal(r.Context(), user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]any{"pal": profile})
}

func (s *Server) setPal(w http.ResponseWriter, r *http.Request) {
	var in service.PalInput
	if !s.decode(w, r, &in) {
		return
	}
	profile, e := s.Service.SetPal(r.Context(), user(r).Subject, in)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]any{"pal": profile})
}
