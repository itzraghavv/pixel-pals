package httpapi

import (
	"github.com/go-chi/chi/v5"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"net/http"
)

func (s *Server) createSpace(w http.ResponseWriter, r *http.Request) {
	var in service.SpaceInput
	if !s.decode(w, r, &in) {
		return
	}
	id, e := s.Service.CreateSpace(r.Context(), user(r).Subject, in)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"spaceId": id})
}
func (s *Server) listSpaces(w http.ResponseWriter, r *http.Request) {
	rows, e := s.Service.Spaces(r.Context(), user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, spacesDTO(rows))
}
func (s *Server) sharedSpaces(w http.ResponseWriter, r *http.Request) {
	rows, e := s.Service.SharedSpaces(r.Context(), user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, spacesDTO(rows))
}
func spacesDTO(rows []db.Space) map[string]any {
	out := make([]any, 0, len(rows))
	for _, v := range rows {
		out = append(out, map[string]any{"id": v.ID, "name": v.Name, "thumbnail": v.ThumbnailUrl, "dimensions": service.Dim(v.Width, v.Height)})
	}
	return map[string]any{"spaces": out}
}
func (s *Server) saveLayout(w http.ResponseWriter, r *http.Request) {
	var in service.LayoutInput
	if !s.decode(w, r, &in) {
		return
	}
	version, e := s.Service.SaveLayout(r.Context(), chi.URLParam(r, "id"), user(r).Subject, in)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"message": "Layout saved", "version": version})
}
func (s *Server) getSpace(w http.ResponseWriter, r *http.Request) {
	space, e := s.Service.GetSpace(r.Context(), chi.URLParam(r, "id"), user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	out := make([]any, 0, len(space.Elements))
	for _, p := range space.Elements {
		out = append(out, map[string]any{"id": p.ID, "x": p.X, "y": p.Y, "element": map[string]any{"id": p.ElementID, "width": p.Width, "height": p.Height, "static": p.Static, "imageUrl": p.ImageUrl}})
	}
	areas := make([]any, 0, len(space.Areas))
	for _, a := range space.Areas {
		areas = append(areas, map[string]any{"x": a.X, "y": a.Y, "areaId": a.AreaID})
	}
	role := "member"
	if space.CreatorID == user(r).Subject {
		role = "owner"
	}
	s.json(w, 200, map[string]any{"id": space.ID, "name": space.Name, "role": role, "replayEnabled": space.ReplayEnabled, "callsEnabled": s.AV != nil, "dimensions": service.Dim(space.Width, space.Height), "elements": out, "areas": areas, "layoutVersion": service.LayoutVersion(space.Elements, space.Areas)})
}
func (s *Server) deleteSpace(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if e := s.Service.DeleteSpace(r.Context(), id, user(r).Subject); e != nil {
		s.fail(w, e)
		return
	}
	if s.Replay != nil {
		// The space is gone either way, and nobody can read a leftover recording. It expires in a day.
		if e := s.Replay.Delete(r.Context(), id); e != nil {
			s.Logger.Warn("could not erase a deleted space's recording", "space_id", id, "error", e)
		}
	}
	s.json(w, 200, map[string]string{"message": "Space deleted"})
}
func (s *Server) addPlacement(w http.ResponseWriter, r *http.Request) {
	var in service.AddPlacementInput
	if !s.decode(w, r, &in) {
		return
	}
	id, e := s.Service.AddPlacement(r.Context(), user(r).Subject, in)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"id": id, "message": "Element added"})
}
func (s *Server) removePlacement(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID string `json:"id" validate:"required,max=128"`
	}
	if !s.decode(w, r, &in) {
		return
	}
	if e := s.Service.RemovePlacement(r.Context(), in.ID, user(r).Subject); e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"message": "Element removed"})
}
func (s *Server) invite(w http.ResponseWriter, r *http.Request) {
	token, e := s.Service.Invite(r.Context(), chi.URLParam(r, "id"), user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"token": token, "acceptPath": "/api/v1/invites/" + token + "/accept"})
}
func (s *Server) acceptInvite(w http.ResponseWriter, r *http.Request) {
	id, e := s.Service.AcceptInvite(r.Context(), chi.URLParam(r, "token"), user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"spaceId": id})
}
