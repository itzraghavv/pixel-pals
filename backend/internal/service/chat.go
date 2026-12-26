package service

import (
	"context"
	"slices"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

// Messages returns a page of space chat, oldest first, ending just before the given message ID.
func (s *Service) Messages(ctx context.Context, id, uid, before string, limit int32) ([]db.ListChatMessagesRow, bool, error) {
	if _, e := s.accessible(ctx, id, uid); e != nil {
		return nil, false, e
	}
	rows, e := s.Repo.ListChatMessages(ctx, db.ListChatMessagesParams{SpaceID: id, Before: before, Limit: limit + 1})
	if e != nil {
		return nil, false, e
	}
	more := len(rows) > int(limit)
	if more {
		rows = rows[:limit]
	}
	slices.Reverse(rows)
	return rows, more, nil
}
