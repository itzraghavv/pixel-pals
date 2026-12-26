package service

import (
	"context"
	"errors"
	"github.com/itzraghavv/pixel-pals/backend/internal/auth"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
	"time"
)

type SpaceInput struct {
	Name       string `json:"name" validate:"required,max=100"`
	Dimensions string `json:"dimensions"`
	MapID      string `json:"mapId" validate:"max=128"`
}

func (s *Service) CreateSpace(ctx context.Context, uid string, in SpaceInput) (string, error) {
	id := ID()
	e := s.Repo.Transaction(ctx, func(q db.Querier) error {
		var w, h int32
		var thumbnail string
		var placements []db.MapElement
		if in.MapID != "" {
			m, e := q.GetMap(ctx, in.MapID)
			if Missing(e) {
				return Fail(400, "MAP_NOT_FOUND", "Unknown map")
			}
			if e != nil {
				return e
			}
			w, h, thumbnail = m.Width, m.Height, m.ThumbnailUrl
			placements, e = q.GetMapElements(ctx, m.ID)
			if e != nil {
				return e
			}
		} else {
			var e error
			w, h, e = Dimensions(in.Dimensions)
			if e != nil {
				return e
			}
		}
		if e := q.CreateSpace(ctx, db.CreateSpaceParams{ID: id, Name: in.Name, Width: w, Height: h, ThumbnailUrl: thumbnail, CreatorID: uid}); e != nil {
			return e
		}
		if e := q.AddMember(ctx, db.AddMemberParams{SpaceID: id, UserID: uid, Role: "owner"}); e != nil {
			return e
		}
		for _, p := range placements {
			if e := q.CreatePlacement(ctx, db.CreatePlacementParams{ID: ID(), SpaceID: id, ElementID: p.ElementID, X: p.X, Y: p.Y}); e != nil {
				return e
			}
		}
		return nil
	})
	return id, e
}
func spaceMissing() error {
	return Fail(404, "SPACE_NOT_FOUND", "Space not found")
}
func (s *Service) owned(ctx context.Context, q db.Querier, id, uid string) (db.Space, error) {
	space, e := q.LockSpace(ctx, id)
	if Missing(e) {
		return space, spaceMissing()
	}
	if e != nil {
		return space, e
	}
	if space.CreatorID != uid {
		return space, Fail(403, "NOT_OWNER", "Only the owner can modify this space")
	}
	return space, nil
}

var ErrSpaceMembership = errors.New("space membership required")

// AuthorizeSpace shares the owner and membership policy between HTTP and WebSocket entry points.
func AuthorizeSpace(ctx context.Context, q interface {
	GetSpace(context.Context, string) (db.Space, error)
	IsMember(context.Context, db.IsMemberParams) (bool, error)
}, id, uid string) (db.Space, error) {
	space, err := q.GetSpace(ctx, id)
	if err != nil || space.CreatorID == uid {
		return space, err
	}
	member, err := q.IsMember(ctx, db.IsMemberParams{SpaceID: id, UserID: uid})
	if err == nil && !member {
		err = ErrSpaceMembership
	}
	return space, err
}

// accessible loads a space the user owns or belongs to, mapping denials to API errors.
func (s *Service) accessible(ctx context.Context, id, uid string) (db.Space, error) {
	space, e := AuthorizeSpace(ctx, s.Repo, id, uid)
	switch {
	case Missing(e):
		return space, spaceMissing()
	case errors.Is(e, ErrSpaceMembership):
		return space, Fail(403, "NOT_MEMBER", "Space membership required")
	}
	return space, e
}

// SpaceDetail is a space with everything needed to draw it.
type SpaceDetail struct {
	db.Space
	Elements []db.GetSpaceElementsRow
	Areas    []db.GetSpaceAreaTilesRow
}

func (s *Service) SharedSpaces(ctx context.Context, uid string) ([]db.Space, error) {
	return s.Repo.ListSharedSpaces(ctx, uid)
}

func (s *Service) GetSpace(ctx context.Context, id, uid string) (SpaceDetail, error) {
	space, e := s.accessible(ctx, id, uid)
	if e != nil {
		return SpaceDetail{}, e
	}
	els, e := s.Repo.GetSpaceElements(ctx, id)
	if e != nil {
		return SpaceDetail{}, e
	}
	areas, e := s.Repo.GetSpaceAreaTiles(ctx, id)
	return SpaceDetail{space, els, areas}, e
}

func (s *Service) DeleteSpace(ctx context.Context, id, uid string) error {
	return s.Repo.Transaction(ctx, func(q db.Querier) error {
		if _, e := s.owned(ctx, q, id, uid); e != nil {
			return e
		}
		if e := q.DeleteSpace(ctx, id); e != nil {
			return e
		}
		return q.EnqueueSpaceEvent(ctx, id)
	})
}
func (s *Service) Invite(ctx context.Context, id, uid string) (string, error) {
	raw, e := auth.Opaque()
	if e != nil {
		return "", e
	}
	e = s.Repo.Transaction(ctx, func(q db.Querier) error {
		if _, e := s.owned(ctx, q, id, uid); e != nil {
			return e
		}
		return q.CreateInvite(ctx, db.CreateInviteParams{TokenHash: auth.Digest(raw), SpaceID: id, ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(7 * 24 * time.Hour), Valid: true}})
	})
	return raw, e
}
func (s *Service) AcceptInvite(ctx context.Context, raw, uid string) (string, error) {
	var id string
	e := s.Repo.Transaction(ctx, func(q db.Querier) error {
		invite, e := q.GetInvite(ctx, auth.Digest(raw))
		if Missing(e) {
			return Fail(404, "INVITE_NOT_FOUND", "Invite is invalid or expired")
		}
		if e != nil {
			return e
		}
		id = invite.SpaceID
		return q.AddMember(ctx, db.AddMemberParams{SpaceID: id, UserID: uid, Role: "member"})
	})
	return id, e
}
