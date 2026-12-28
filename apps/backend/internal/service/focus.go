package service

import (
	"context"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

// StreakMinimum is the focus time that makes a day count towards a streak.
const StreakMinimum = 5 * 60

type FocusStats struct {
	TodaySeconds int64 `json:"todaySeconds"`
	TotalSeconds int64 `json:"totalSeconds"`
	StreakDays   int   `json:"streakDays"`
}

type FocusRank struct {
	UserID   string `json:"userId"`
	Username string `json:"username"`
	Seconds  int64  `json:"seconds"`
}

// Streak counts consecutive days of focus, newest first in days. A streak is still
// alive while today has not reached the minimum yet.
func Streak(days []db.ListFocusDaysRow, now time.Time) int {
	today := now.UTC().Truncate(24 * time.Hour)
	next, streak := today, 0
	for _, day := range days {
		if day.Seconds < StreakMinimum {
			continue
		}
		date := day.Day.Time.UTC()
		if streak == 0 && date.Equal(today.AddDate(0, 0, -1)) {
			next = date
		}
		if !date.Equal(next) {
			break
		}
		streak++
		next = next.AddDate(0, 0, -1)
	}
	return streak
}

// Focus returns the caller's own focus record and the space's weekly ranking.
func (s *Service) Focus(ctx context.Context, spaceID, uid string, now time.Time,
	leaderboard func(context.Context, string, time.Time) ([]activity.FocusScore, error),
) (FocusStats, []FocusRank, error) {
	var stats FocusStats
	if _, e := s.accessible(ctx, spaceID, uid); e != nil {
		return stats, nil, e
	}
	days, e := s.Repo.ListFocusDays(ctx, uid)
	if e != nil {
		return stats, nil, e
	}
	if stats.TotalSeconds, e = s.Repo.FocusTotal(ctx, uid); e != nil {
		return stats, nil, e
	}
	stats.StreakDays = Streak(days, now)
	if len(days) > 0 && days[0].Day.Time.Equal(now.UTC().Truncate(24*time.Hour)) {
		stats.TodaySeconds = int64(days[0].Seconds)
	}
	ranks := []FocusRank{}
	if leaderboard == nil {
		return stats, ranks, nil
	}
	scores, e := leaderboard(ctx, spaceID, now)
	if e != nil {
		return stats, nil, e
	}
	ids := make([]string, len(scores))
	for i, score := range scores {
		ids[i] = score.UserID
	}
	users, e := s.Repo.Usernames(ctx, ids)
	if e != nil {
		return stats, nil, e
	}
	names := make(map[string]string, len(users))
	for _, user := range users {
		names[user.ID] = user.Username
	}
	for _, score := range scores {
		if name, ok := names[score.UserID]; ok {
			ranks = append(ranks, FocusRank{score.UserID, name, score.Seconds})
		}
	}
	return stats, ranks, nil
}
