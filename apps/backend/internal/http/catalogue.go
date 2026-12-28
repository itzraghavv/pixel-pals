package httpapi

import (
	"github.com/go-chi/chi/v5"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"net/http"
)

func avatarDTO(a db.Avatar) any {
	return map[string]any{"id": a.ID, "name": a.Name, "imageUrl": a.ImageUrl}
}
func elementDTO(e db.Element) any {
	return map[string]any{"id": e.ID, "width": e.Width, "height": e.Height, "static": e.Static, "imageUrl": e.ImageUrl}
}
func (s *Server) avatars(w http.ResponseWriter, r *http.Request) {
	rows, e := s.Service.Avatars(r.Context())
	if e != nil {
		s.fail(w, e)
		return
	}
	out := make([]any, 0, len(rows))
	for _, v := range rows {
		out = append(out, avatarDTO(v))
	}
	s.json(w, 200, map[string]any{"avatars": out})
}
func (s *Server) elements(w http.ResponseWriter, r *http.Request) {
	rows, e := s.Service.Elements(r.Context())
	if e != nil {
		s.fail(w, e)
		return
	}
	out := make([]any, 0, len(rows))
	for _, v := range rows {
		out = append(out, elementDTO(v))
	}
	s.json(w, 200, map[string]any{"elements": out})
}
func (s *Server) maps(w http.ResponseWriter, r *http.Request) {
	rows, e := s.Service.Maps(r.Context())
	if e != nil {
		s.fail(w, e)
		return
	}
	out := make([]any, 0, len(rows))
	for _, v := range rows {
		out = append(out, map[string]any{"id": v.ID, "name": v.Name, "thumbnail": v.ThumbnailUrl, "dimensions": service.Dim(v.Width, v.Height)})
	}
	s.json(w, 200, map[string]any{"maps": out})
}
func (s *Server) createAvatar(w http.ResponseWriter, r *http.Request) {
	var in service.AvatarInput
	if !s.decode(w, r, &in) {
		return
	}
	id, e := s.Service.CreateAvatar(r.Context(), in)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"avatarId": id})
}
func (s *Server) createElement(w http.ResponseWriter, r *http.Request) {
	var in service.ElementInput
	if !s.decode(w, r, &in) {
		return
	}
	id, e := s.Service.CreateElement(r.Context(), in)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"id": id})
}
func (s *Server) updateElement(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ImageURL string `json:"imageUrl" validate:"required,http_url,max=2048"`
	}
	if !s.decode(w, r, &in) {
		return
	}
	if e := s.Service.UpdateElement(r.Context(), chi.URLParam(r, "id"), in.ImageURL); e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"message": "Element updated"})
}
func (s *Server) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	if e := s.Service.DeleteAvatar(r.Context(), chi.URLParam(r, "id")); e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"message": "Avatar deleted"})
}
func (s *Server) deleteElement(w http.ResponseWriter, r *http.Request) {
	if e := s.Service.DeleteElement(r.Context(), chi.URLParam(r, "id")); e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"message": "Element deleted"})
}
func (s *Server) createMap(w http.ResponseWriter, r *http.Request) {
	var in service.MapInput
	if !s.decode(w, r, &in) {
		return
	}
	id, e := s.Service.CreateMap(r.Context(), in)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"id": id})
}
func (s *Server) setAvatar(w http.ResponseWriter, r *http.Request) {
	var in struct {
		AvatarID string `json:"avatarId" validate:"required,max=128"`
	}
	if !s.decode(w, r, &in) {
		return
	}
	e := s.Service.SetAvatar(r.Context(), user(r).Subject, in.AvatarID)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, map[string]string{"message": "Avatar updated"})
}
func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	u, a, e := s.Service.Me(r.Context(), user(r).Subject)
	if e != nil {
		s.fail(w, e)
		return
	}
	var avatar any
	if a != nil {
		avatar = avatarDTO(*a)
	}
	s.json(w, 200, map[string]any{"id": u.ID, "username": u.Username, "role": u.Role, "avatar": avatar})
}
func (s *Server) upload(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ContentType string `json:"contentType" validate:"required,oneof=image/png image/webp"`
		Size        int64  `json:"size" validate:"min=1,max=2097152"`
	}
	if !s.decode(w, r, &in) {
		return
	}
	if s.Upload == nil {
		s.fail(w, service.Fail(503, "UPLOADS_DISABLED", "Uploads are not configured"))
		return
	}
	result, e := s.Upload.Sign(r.Context(), in.ContentType, in.Size)
	if e != nil {
		s.fail(w, e)
		return
	}
	s.json(w, 200, result)
}
