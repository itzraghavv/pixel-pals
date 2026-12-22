package service

import (
	"context"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/itzraghavv/pixel-pals/backend/internal/pal"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

type PalInput struct {
	Species string `json:"species" validate:"required,oneof=ember pebble sprout"`
	Name    string `json:"name" validate:"required,max=100"`
}

// Pal returns nil when the user has not chosen one.
func (s *Service) Pal(ctx context.Context, uid string) (*pal.Profile, error) {
	row, e := s.Repo.GetPal(ctx, uid)
	if Missing(e) {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	profile := pal.ProfileOf(row, time.Now())
	return &profile, nil
}

// SetPal adopts a pal, or renames or restyles the one the user has, keeping its experience.
func (s *Service) SetPal(ctx context.Context, uid string, in PalInput) (*pal.Profile, error) {
	name := strings.TrimSpace(in.Name)
	// Format characters include the bidirectional overrides that can disguise text.
	hidden := func(r rune) bool { return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) }
	if name == "" || utf8.RuneCountInString(name) > 20 || strings.ContainsFunc(name, hidden) {
		return nil, Fail(400, "INVALID_NAME", "Name your pal with 1 to 20 visible characters")
	}
	row, e := s.Repo.UpsertPal(ctx, db.UpsertPalParams{UserID: uid, Species: in.Species, Name: name})
	if e != nil {
		return nil, e
	}
	profile := pal.ProfileOf(row, time.Now())
	return &profile, nil
}
