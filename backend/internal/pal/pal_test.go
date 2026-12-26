package pal

import (
	"testing"
	"time"
)

func TestLevels(t *testing.T) {
	for xp, want := range map[int64]int{0: 1, 19: 1, 20: 2, 79: 2, 80: 3, 180: 4} {
		if got := Level(xp); got != want {
			t.Errorf("Level(%d) = %d, want %d", xp, got, want)
		}
	}
	if LevelStart(3) != 80 {
		t.Errorf("LevelStart(3) = %d", LevelStart(3))
	}
}

func TestMood(t *testing.T) {
	now := time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)
	for _, test := range []struct {
		petted, fed time.Time
		want        string
	}{
		{want: "sleepy"},
		{petted: now.Add(-time.Hour), want: "happy"},
		{petted: now.Add(-30 * time.Hour), fed: now.Add(-5 * time.Hour), want: "content"},
	} {
		if got := Mood(test.petted, test.fed, now); got != test.want {
			t.Errorf("got %s, want %s", got, test.want)
		}
	}
}
