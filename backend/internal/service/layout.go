package service

import (
	"context"
	"fmt"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

type AreaTileInput struct {
	X      *int32 `json:"x" validate:"required,gte=0,lte=1000"`
	Y      *int32 `json:"y" validate:"required,gte=0,lte=1000"`
	AreaID string `json:"areaId" validate:"required,max=64"`
}
type LayoutInput struct {
	Elements []PlacementInput `json:"elements" validate:"required,max=10000,dive"`
	Areas    []AreaTileInput  `json:"areas" validate:"required,max=10000,dive"`
}

// SaveLayout replaces every placement and private area in one transaction, so live
// rooms reload once and never see a half-saved layout.
func (s *Service) SaveLayout(ctx context.Context, id, uid string, in LayoutInput) error {
	return s.Repo.Transaction(ctx, func(q db.Querier) error {
		space, e := s.owned(ctx, q, id, uid)
		if e != nil {
			return e
		}
		placements := db.CreatePlacementsParams{SpaceID: id}
		elements := map[string]db.Element{}
		// Saving replaces the whole layout, so a deleted element may stay, but not gain copies.
		deletedLeft := map[string]int64{}
		for _, p := range in.Elements {
			el, known := elements[p.ElementID]
			if !known {
				el, e = q.GetElement(ctx, p.ElementID)
				if Missing(e) {
					return Fail(400, "ELEMENT_NOT_FOUND", "Unknown element")
				}
				if e != nil {
					return e
				}
				if el.DeletedAt.Valid {
					deletedLeft[el.ID], e = q.CountSpaceElement(ctx, db.CountSpaceElementParams{SpaceID: id, ElementID: el.ID})
					if e != nil {
						return e
					}
				}
				elements[p.ElementID] = el
			}
			if el.DeletedAt.Valid {
				if deletedLeft[el.ID] == 0 {
					return deletedElement(el, p)
				}
				deletedLeft[el.ID]--
			}
			if !Fits(*p.X, *p.Y, space.Width, space.Height, el.Width, el.Height) {
				return Fail(400, "OUT_OF_BOUNDS", "Element footprint is outside space")
			}
			placements.Ids = append(placements.Ids, ID())
			placements.ElementIds = append(placements.ElementIds, el.ID)
			placements.Xs = append(placements.Xs, *p.X)
			placements.Ys = append(placements.Ys, *p.Y)
		}
		areas := db.CreateSpaceAreasParams{SpaceID: id}
		seen := map[[2]int32]bool{}
		for _, a := range in.Areas {
			tile := [2]int32{*a.X, *a.Y}
			if !Fits(*a.X, *a.Y, space.Width, space.Height, 1, 1) || seen[tile] {
				return Fail(400, "INVALID_AREA", "Area tiles must be unique and inside the space")
			}
			seen[tile] = true
			areas.Xs = append(areas.Xs, *a.X)
			areas.Ys = append(areas.Ys, *a.Y)
			areas.AreaIds = append(areas.AreaIds, a.AreaID)
		}
		if e = q.ClearSpaceElements(ctx, id); e != nil {
			return e
		}
		if e = q.CreatePlacements(ctx, placements); e != nil {
			return e
		}
		if e = q.ClearSpaceAreas(ctx, id); e != nil {
			return e
		}
		if e = q.CreateSpaceAreas(ctx, areas); e != nil {
			return e
		}
		return q.EnqueueSpaceEvent(ctx, id)
	})
}

// deletedElement says where the element is, because it is no longer in the catalogue to look for.
func deletedElement(el db.Element, p PlacementInput) error {
	return Fail(400, "ELEMENT_DELETED", fmt.Sprintf("The %d by %d element in column %d, row %d was deleted from the catalogue and cannot be added. Remove it, then save again.", el.Width, el.Height, *p.X+1, *p.Y+1))
}
