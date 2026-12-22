// Package pal holds the pet companion rules shared by the API and realtime services.
package pal

import (
	"math"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

// Experience needed for level n is levelStep*(n-1)^2, so each level takes longer.
const levelStep = 20

func Level(xp int64) int { return 1 + int(math.Sqrt(float64(xp/levelStep))) }

// LevelStart is the experience at which a level begins.
func LevelStart(level int) int64 { return levelStep * int64(level-1) * int64(level-1) }

// Mood follows from the last time anyone petted or fed the pal, so nothing has to
// update it on a schedule.
func Mood(petted, fed, now time.Time) string {
	last := petted
	if fed.After(last) {
		last = fed
	}
	switch since := now.Sub(last); {
	case since < 4*time.Hour:
		return "happy"
	case since < 24*time.Hour:
		return "content"
	default:
		return "sleepy"
	}
}

// View is how a pal looks to other people.
type View struct {
	Species string `json:"species"`
	Name    string `json:"name"`
	Level   int    `json:"level"`
	Mood    string `json:"mood"`
}

func ViewOf(p db.Pal, now time.Time) View {
	return View{p.Species, p.Name, Level(p.Xp), Mood(p.PettedAt.Time, p.FedAt.Time, now)}
}

// Profile is a View plus the owner's progress towards the next level.
type Profile struct {
	View
	XP        int64 `json:"xp"`
	LevelXP   int64 `json:"levelXp"`
	NextLevel int64 `json:"nextLevelXp"`
}

func ProfileOf(p db.Pal, now time.Time) Profile {
	view := ViewOf(p, now)
	return Profile{view, p.Xp, LevelStart(view.Level), LevelStart(view.Level + 1)}
}
