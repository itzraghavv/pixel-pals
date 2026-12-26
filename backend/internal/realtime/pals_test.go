package realtime

import (
	"context"
	"encoding/json"
	"sync"
	"testing"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
)

// clockRoom drives a room directly, with a clock the test controls.
type clockRoom struct {
	*room
	now time.Time
}

func newClockRoom() *clockRoom {
	f := &clockRoom{room: newRoom(), now: time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)}
	f.grid = grid{width: 5, height: 5, blocked: make([]bool, 25)}
	f.room.now = func() time.Time { return f.now }
	return f
}

func (f *clockRoom) enter(t *testing.T, id string) *client {
	t.Helper()
	c := newClient()
	c.identity = identity{UserID: id, Username: id}
	if err := f.join(c); err != nil {
		t.Fatal(err)
	}
	return c
}

func (f *clockRoom) wait(seconds int) { f.now = f.now.Add(time.Duration(seconds) * time.Second) }

func TestPalEarnsFromTimeAndChat(t *testing.T) {
	f := newClockRoom()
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
	if c.pal.Xp != 3+1 || saved != 4 {
		t.Fatalf("xp = %d, saved = %d", c.pal.Xp, saved)
	}
}

func TestPalCareNeedsToBeClose(t *testing.T) {
	f := newClockRoom()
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

func newPal(userID string) *client {
	c := newClient()
	c.identity = identity{UserID: userID, Username: userID}
	c.pal = &companion{Pal: db.Pal{UserID: userID, Species: "ember", Name: "Kit"}}
	return c
}

func TestPalTimeSettlesWhenLeavingAndCarriesOver(t *testing.T) {
	f := newClockRoom()
	saved := 0
	f.saveXP = func(_ string, points int) { saved += points }
	first, second := newPal("ada"), newPal("ada")
	if err := f.join(first); err != nil {
		t.Fatal(err)
	}
	f.wait(50)
	if err := f.join(second); err != nil { // The same person from a new connection.
		t.Fatal(err)
	}
	f.wait(20)
	f.leave(second)
	if saved != 1 {
		t.Fatalf("saved %d for 70 seconds", saved)
	}
}

func TestPalMoodFadesForPeopleWhoStay(t *testing.T) {
	f := newClockRoom()
	bob, ada := f.enter(t, "bob"), newPal("ada")
	ada.pal.FedAt = pgtype.Timestamptz{Time: f.now, Valid: true}
	if err := f.join(ada); err != nil {
		t.Fatal(err)
	}
	for len(bob.out) > 0 {
		<-bob.out
	}
	f.tickPals()
	if len(bob.out) != 0 {
		t.Fatal("told about an unchanged mood")
	}
	ada.pal.countedUntil = f.now.Add(5 * 60 * 60 * 1e9) // Leave time experience out of this test.
	f.wait(4*60*60 + 1)
	f.tickPals()
	f.tickPals()
	if len(bob.out) != 1 || (<-bob.out).Type != "pal" || f.palView(ada).Mood != "content" {
		t.Fatal("a faded mood should be announced once")
	}
}

type palRepo struct {
	fixtureRepo
	mu     sync.Mutex
	points int64
}

func (r *palRepo) GetPal(_ context.Context, id string) (db.Pal, error) {
	return db.Pal{UserID: id, Species: "ember", Name: "Kit"}, nil
}

func (r *palRepo) AddPalXP(_ context.Context, p db.AddPalXPParams) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.points += p.Points
	return nil
}

// claims is an in-memory CareStore whose cooldowns never end.
type claims struct {
	mu   sync.Mutex
	seen map[string]bool
}

func (c *claims) Claim(_ context.Context, carer, owner, action string) (bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	key := carer + owner + action
	first := !c.seen[key]
	c.seen[key] = true
	return first, nil
}

func (c *claims) ClaimChat(ctx context.Context, userID string) (bool, error) {
	return c.Claim(ctx, userID, "", "chat")
}

func TestCareAndChatEarnOnceWithinCooldown(t *testing.T) {
	repo := &palRepo{}
	s, url, tokens := startWithOptions(t, repo, Options{Care: &claims{seen: map[string]bool{}}})
	for range 2 { // Joining again does not reset the limits.
		a, _ := joinSocket(t, url, issue(t, tokens, "a"))
		for range 2 {
			send(t, a, "pal", palRequest{Action: "feed", UserID: "a"})
		}
		send(t, a, "chat", map[string]string{"text": "hello"})
		for reactions, chats := 0, 0; reactions < 2 || chats < 1; {
			var msg struct {
				Type    string
				Payload json.RawMessage
			}
			if err := a.ReadJSON(&msg); err != nil {
				t.Fatal(err)
			}
			switch msg.Type {
			case "pal-reaction":
				reactions++
			case "chat":
				chats++
			}
		}
		// Rewards come back through the room, so wait for the queue before leaving.
		done := make(chan struct{})
		s.later(func(context.Context) error { close(done); return nil })
		<-done
		_ = a.Close()
	}
	s.Shutdown()
	if repo.points != careXP+1 {
		t.Fatalf("earned %d, want %d", repo.points, careXP+1)
	}
}
