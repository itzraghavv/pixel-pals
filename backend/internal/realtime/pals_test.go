package realtime

import (
	"testing"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

func TestPalEarnsFromTimeFocusAndChat(t *testing.T) {
	f := newFocusRoom()
	saved := 0
	f.saveXP = func(_ string, points int) { saved += points }
	c := newClient()
	c.identity = identity{UserID: "ada"}
	c.pal = &companion{Pal: db.Pal{UserID: "ada", Species: "ember", Name: "Kit"}}
	if err := f.join(c); err != nil {
		t.Fatal(err)
	}
	f.wait(150) // Two whole minutes present.
	f.tickPals()
	f.wait(30) // The half minute carries over to the third.
	f.tickPals()
	if c.pal.Xp != 3 {
		t.Fatalf("time: xp = %d", c.pal.Xp)
	}
	f.chat(c, chatRequest{Text: "hi", Channel: channelSpace})
	f.chat(c, chatRequest{Text: "again", Channel: channelSpace})
	f.focusCommand(c, focusRequest{Action: "start", FocusMinutes: 1, BreakMinutes: 1})
	f.wait(45)
	f.tickFocus()
	f.wait(15)
	f.tickFocus()
	if c.pal.Xp != 3+1+2 || saved != 6 {
		t.Fatalf("xp = %d, saved = %d", c.pal.Xp, saved)
	}
}

func TestPalCareNeedsToBeClose(t *testing.T) {
	f := newFocusRoom()
	ada, bob := f.enter(t, "ada"), newClient()
	bob.identity = identity{UserID: "bob"}
	bob.pal = &companion{Pal: db.Pal{Species: "pebble", Name: "Rock"}}
	if err := f.join(bob); err != nil {
		t.Fatal(err)
	}
	place := func(id string, p point) {
		player := f.players[id]
		player.position = p
		f.players[id] = player
	}
	place("ada", point{0, 0})
	place("bob", point{3, 0})
	if f.care(ada, palRequest{Action: "pet", UserID: "bob"}) {
		t.Fatal("petted from too far")
	}
	if f.care(bob, palRequest{Action: "pet", UserID: "ada"}) {
		t.Fatal("petted a pal that does not exist")
	}
	place("bob", point{2, 2})
	if !f.care(ada, palRequest{Action: "feed", UserID: "bob"}) || f.palView(bob).Mood != "happy" {
		t.Fatal("feeding nearby did nothing")
	}
	f.rewardCare("bob")
	if bob.pal.Xp != careXP {
		t.Fatalf("xp = %d", bob.pal.Xp)
	}
}
