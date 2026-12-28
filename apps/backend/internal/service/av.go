package service

import "context"

// AVMember checks that a user may join a space's call and returns the name to show.
func (s *Service) AVMember(ctx context.Context, spaceID, userID string) (string, error) {
	if _, e := s.accessible(ctx, spaceID, userID); e != nil {
		return "", e
	}
	u, _, e := s.Me(ctx, userID)
	return u.Username, e
}
