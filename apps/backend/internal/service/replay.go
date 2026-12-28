package service

import (
	"context"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

// SetReplay switches recording for a space. Only its owner may.
func (s *Service) SetReplay(ctx context.Context, id, uid string, enabled bool) error {
	return s.Repo.Transaction(ctx, func(q db.Querier) error {
		if _, e := s.owned(ctx, q, id, uid); e != nil {
			return e
		}
		if e := q.SetSpaceReplay(ctx, db.SetSpaceReplayParams{ID: id, ReplayEnabled: enabled}); e != nil {
			return e
		}
		// Tells the realtime room to start or stop.
		return q.EnqueueSpaceEvent(ctx, id)
	})
}

// DeleteReplay has erase remove what was recorded. Only the space's owner may.
func (s *Service) DeleteReplay(ctx context.Context, id, uid string, erase func(context.Context) error) error {
	return s.Repo.Transaction(ctx, func(q db.Querier) error {
		if _, e := s.owned(ctx, q, id, uid); e != nil {
			return e
		}
		if e := erase(ctx); e != nil {
			return e
		}
		// Tells everyone inside, and has a room that is still recording start with a snapshot.
		return q.EnqueueSpaceEvent(ctx, id)
	})
}

// ReplayEnabled reports the setting to anyone allowed into the space.
func (s *Service) ReplayEnabled(ctx context.Context, id, uid string) (bool, error) {
	space, e := s.accessible(ctx, id, uid)
	return space.ReplayEnabled, e
}
