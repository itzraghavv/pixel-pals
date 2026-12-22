package service

import (
	"testing"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
)

func TestStreak(t *testing.T) {
	now := time.Date(2026, 1, 10, 15, 0, 0, 0, time.UTC)
	day := func(ago int, seconds int32) db.ListFocusDaysRow {
		return db.ListFocusDaysRow{Seconds: seconds, Day: pgtype.Date{Time: now.Truncate(24*time.Hour).AddDate(0, 0, -ago), Valid: true}}
	}
	for name, test := range map[string]struct {
		days []db.ListFocusDaysRow
		want int
	}{
		"none":                    {nil, 0},
		"today and before":        {[]db.ListFocusDaysRow{day(0, 600), day(1, 600), day(2, 600), day(4, 600)}, 3},
		"not yet focused today":   {[]db.ListFocusDaysRow{day(1, 600), day(2, 600)}, 2},
		"too little today":        {[]db.ListFocusDaysRow{day(0, 10), day(1, 600)}, 1},
		"broken before yesterday": {[]db.ListFocusDaysRow{day(2, 600)}, 0},
	} {
		if got := Streak(test.days, now); got != test.want {
			t.Errorf("%s: got %d, want %d", name, got, test.want)
		}
	}
}
