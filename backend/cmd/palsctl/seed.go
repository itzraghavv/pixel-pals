package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"

	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

// The images it refers to are served by the web app; apps/web/scripts/make-art.mjs draws them.
//
//go:embed seed.json
var seedJSON []byte

type seedData struct {
	Avatars []struct {
		ID, Name, ImageURL string
	}
	Elements []struct {
		ID, ImageURL  string
		Width, Height int32
		Static        bool
	}
	Maps []mapSeed
}
type mapSeed struct {
	ID, Name, Thumbnail string
	Width, Height       int32
	Elements            []placementSeed
}
type placementSeed struct {
	elementID string
	x, y      int32
}

// UnmarshalJSON reads the compact ["element-id", x, y] form.
func (p *placementSeed) UnmarshalJSON(data []byte) error {
	fields := []any{&p.elementID, &p.x, &p.y}
	if e := json.Unmarshal(data, &fields); e != nil {
		return fmt.Errorf("placement %s: %w", data, e)
	}
	return nil
}

func seedMap(ctx context.Context, q db.Querier, m mapSeed) error {
	if e := q.CreateMap(ctx, db.CreateMapParams{ID: m.ID, Name: m.Name, Width: m.Width, Height: m.Height, ThumbnailUrl: m.Thumbnail}); e != nil {
		return e
	}
	for _, p := range m.Elements {
		if e := q.CreateMapElement(ctx, db.CreateMapElementParams{ID: service.ID(), MapID: m.ID, ElementID: p.elementID, X: p.x, Y: p.y}); e != nil {
			return e
		}
	}
	return nil
}
