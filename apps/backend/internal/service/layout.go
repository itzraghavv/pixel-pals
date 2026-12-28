package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"slices"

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
	// Version is the LayoutVersion these changes were made to. Empty skips the check.
	Version string `json:"version" validate:"omitempty,max=64"`
}

// LayoutVersion identifies what a layout contains, whatever order it is read in.
func LayoutVersion(elements []db.GetSpaceElementsRow, areas []db.GetSpaceAreaTilesRow) string {
	lines := make([]string, 0, len(elements)+len(areas))
	for _, e := range elements {
		lines = append(lines, fmt.Sprintf("e%d,%d,%q", e.X, e.Y, e.ElementID))
	}
	for _, a := range areas {
		lines = append(lines, fmt.Sprintf("a%d,%d,%q", a.X, a.Y, a.AreaID))
	}
	slices.Sort(lines)
	sum := sha256.Sum256(fmt.Appendln(nil, lines))
	return hex.EncodeToString(sum[:16])
}

func storedLayoutVersion(ctx context.Context, q db.Querier, id string) (string, error) {
	elements, e := q.GetSpaceElements(ctx, id)
	if e != nil {
		return "", e
	}
	areas, e := q.GetSpaceAreaTiles(ctx, id)
	return LayoutVersion(elements, areas), e
}

// SaveLayout replaces every placement and private area in one transaction, so live
// rooms reload once and never see a half-saved layout. It refuses changes made to an
// older layout, and returns the version it saved.
func (s *Service) SaveLayout(ctx context.Context, id, uid string, in LayoutInput) (version string, err error) {
	err = s.Repo.Transaction(ctx, func(q db.Querier) error {
		space, e := s.owned(ctx, q, id, uid)
		if e != nil {
			return e
		}
		before, e := storedLayoutVersion(ctx, q, id)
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
		if version, e = storedLayoutVersion(ctx, q, id); e != nil {
			return e
		}
		// Saving what is already there is safe, such as a retry after a lost answer.
		if in.Version != "" && in.Version != before && version != before {
			return Fail(409, "LAYOUT_CHANGED", "This space was changed somewhere else after you opened it here. Reload the page to get the latest layout. Your unsaved changes will be lost.")
		}
		return q.EnqueueSpaceEvent(ctx, id)
	})
	return version, err
}

// deletedElement says where the element is, because it is no longer in the catalogue to look for.
func deletedElement(el db.Element, p PlacementInput) error {
	return Fail(400, "ELEMENT_DELETED", fmt.Sprintf("The %d by %d element in column %d, row %d was deleted from the catalogue and cannot be added. Remove it, then save again.", el.Width, el.Height, *p.X+1, *p.Y+1))
}
