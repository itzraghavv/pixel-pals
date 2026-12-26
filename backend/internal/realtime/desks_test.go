package realtime

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

func deskRoom(t *testing.T) (*room, map[string]*client, *[][]byte) {
	t.Helper()
	r := newRoom(false)
	r.grid = grid{width: 6, height: 1, blocked: make([]bool, 6)}
	saved := new([][]byte)
	r.desks.remove = func(string) {}
	r.desks.save = func(_ string, _ point, updates [][]byte, done func(bool)) {
		*saved = updates
		done(true)
	}
	clients := map[string]*client{}
	for _, id := range []string{"a", "b"} {
		c := newClient()
		c.UserID = id
		c.owner = id == "a"
		clients[id] = c
		if err := r.join(c); err != nil {
			t.Fatal(err)
		}
	}
	return r, clients, saved
}

// received drains a client's queue and returns the messages of one type.
func received(c *client, kind string) []any {
	var found []any
	for {
		select {
		case msg := <-c.out:
			if msg.Type == kind {
				found = append(found, msg.Payload)
			}
		default:
			return found
		}
	}
}

func put(r *room, id string, p point) {
	player := r.players[id]
	player.position = p
	r.players[id] = player
	r.syncDesks()
}

func TestOnlyTheOwnerPlacesDesks(t *testing.T) {
	r, c, _ := deskRoom(t)
	r.manageDesk(c["b"], deskRequest{Action: "place"})
	if len(r.desks.list) != 0 {
		t.Fatal("a member placed a desk")
	}
	r.manageDesk(c["a"], deskRequest{Action: "place"})
	r.manageDesk(c["a"], deskRequest{Action: "place"})
	if len(r.desks.list) != 1 {
		t.Fatalf("got %d desks, want one per tile", len(r.desks.list))
	}
	r.manageDesk(c["b"], deskRequest{Action: "remove", ID: r.desks.list[0].id})
	if len(r.desks.list) != 1 {
		t.Fatal("a member removed a desk")
	}
	r.manageDesk(c["a"], deskRequest{Action: "remove", ID: r.desks.list[0].id})
	if len(r.desks.list) != 0 {
		t.Fatal("desk not removed")
	}
}

func TestDeskDocumentStaysAtTheDesk(t *testing.T) {
	r, c, saved := deskRoom(t)
	put(r, "a", point{0, 0})
	put(r, "b", point{4, 0})
	r.manageDesk(c["a"], deskRequest{Action: "place"})
	r.syncDesks()
	id := r.desks.list[0].id
	received(c["b"], "")

	r.editDesk(c["a"], deskRequest{ID: id, Update: []byte("one")})
	r.editDesk(c["b"], deskRequest{ID: id, Update: []byte("from afar")})
	if got := received(c["b"], "desk-update"); len(got) != 0 {
		t.Fatal("someone away from the desk received an update")
	}
	if len(r.desks.list[0].updates) != 1 {
		t.Fatal("someone away from the desk changed it")
	}

	put(r, "b", point{1, 0})
	opened := received(c["b"], "desk-open")
	if len(opened) != 1 || len(opened[0].(map[string]any)["updates"].([][]byte)) != 1 {
		t.Fatalf("arriving got %v", opened)
	}
	r.editDesk(c["b"], deskRequest{ID: id, Update: []byte("two")})
	if len(received(c["a"], "desk-update")) != 1 || len(received(c["b"], "desk-update")) != 0 {
		t.Fatal("an update goes to the others at the desk only")
	}

	put(r, "a", point{3, 0})
	put(r, "b", point{4, 0})
	if len(*saved) != 2 {
		t.Fatalf("saved %d updates when the desk emptied, want 2", len(*saved))
	}
}

func TestDeskRespectsPrivateAreas(t *testing.T) {
	r, c, _ := deskRoom(t)
	put(r, "a", point{0, 0})
	r.grid.areas = map[point]string{{0, 0}: "office"}
	r.manageDesk(c["a"], deskRequest{Action: "place"})
	put(r, "b", point{1, 0})
	if r.desks.seats["b"] != "" || r.desks.seats["a"] == "" {
		t.Fatalf("seats %v", r.desks.seats)
	}
}

func TestDeskCompactionAndCap(t *testing.T) {
	r, c, _ := deskRoom(t)
	put(r, "a", point{0, 0})
	r.manageDesk(c["a"], deskRequest{Action: "place"})
	r.syncDesks()
	d := r.desks.list[0]
	received(c["a"], "")
	for range compactEntries + 1 {
		r.editDesk(c["a"], deskRequest{ID: d.id, Update: []byte("x")})
	}
	asked := received(c["a"], "desk-compact")
	if len(asked) != 1 {
		t.Fatalf("asked to compact %d times", len(asked))
	}
	r.editDesk(c["a"], deskRequest{ID: d.id, Update: []byte("later")})
	r.snapshotDesk(c["a"], deskRequest{ID: d.id, Seq: d.compactSeq, State: []byte("state")})
	if len(d.updates) != 2 || string(d.updates[0]) != "state" || string(d.updates[1]) != "later" || d.size != 10 {
		t.Fatalf("after compaction %q, %d bytes", d.updates, d.size)
	}
	r.snapshotDesk(c["a"], deskRequest{ID: d.id, Seq: 2, State: []byte("uninvited")})
	if string(d.updates[0]) != "state" {
		t.Fatal("accepted a snapshot nobody asked for")
	}

	received(c["a"], "")
	r.editDesk(c["a"], deskRequest{ID: d.id, Update: bytes.Repeat([]byte("y"), maxDeskBytes)})
	if len(d.updates) != 2 || len(received(c["a"], "desk-open")) != 1 {
		t.Fatal("an update over the cap must be refused and the client resynced")
	}
}

func TestTheClosestDeskIsUsed(t *testing.T) {
	r, c, _ := deskRoom(t)
	for x := range 3 {
		put(r, "a", point{x, 0})
		r.manageDesk(c["a"], deskRequest{Action: "place"})
	}
	for x := range 3 {
		if got := r.deskAt(point{x, 0}); got != r.desks.list[x].id {
			t.Fatalf("standing on desk %d opens another", x)
		}
	}
	if got := r.deskAt(point{3, 0}); got != r.desks.list[2].id {
		t.Fatal("standing beside the last desk opens another")
	}
}

func TestDeskSaveIsRetriedUntilItWorks(t *testing.T) {
	r, c, _ := deskRoom(t)
	var saves [][][]byte
	var answer func(bool)
	r.desks.save = func(_ string, _ point, updates [][]byte, done func(bool)) {
		saves, answer = append(saves, updates), done
	}
	r.manageDesk(c["a"], deskRequest{Action: "place"})
	r.syncDesks()
	answer(false) // Even creating it failed.
	r.editDesk(c["a"], deskRequest{ID: r.desks.list[0].id, Update: []byte("one")})
	r.saveDesks()
	r.saveDesks()
	if len(saves) != 2 {
		t.Fatalf("saved %d times, want one save at a time", len(saves))
	}
	r.editDesk(c["a"], deskRequest{ID: r.desks.list[0].id, Update: []byte("two")})
	answer(true)
	if !r.unsavedDesks() {
		t.Fatal("a change made during a save counts as saved")
	}
	r.saveDesks()
	answer(true)
	if r.unsavedDesks() || len(saves) != 3 || len(saves[2]) != 2 {
		t.Fatalf("after recovery: unsaved %v, saves %q", r.unsavedDesks(), saves)
	}
}

// deskShelf is a DeskStore that outlives a server, like the database.
type deskShelf struct {
	sync.Mutex
	rows map[string]db.Desk
	down bool
}

func (s *deskShelf) ListDesks(_ context.Context, spaceID string) ([]db.Desk, error) {
	s.Lock()
	defer s.Unlock()
	var found []db.Desk
	for _, row := range s.rows {
		if row.SpaceID == spaceID {
			found = append(found, row)
		}
	}
	return found, nil
}

func (s *deskShelf) DeleteDesk(_ context.Context, id string) error {
	s.Lock()
	defer s.Unlock()
	delete(s.rows, id)
	return nil
}

func (s *deskShelf) SaveDesk(_ context.Context, p db.SaveDeskParams) error {
	s.Lock()
	defer s.Unlock()
	if s.down {
		return errors.New("database unavailable")
	}
	s.rows[p.ID] = db.Desk(p)
	return nil
}

func TestDeskSurvivesARestartUntilRemoved(t *testing.T) {
	shelf := &deskShelf{rows: map[string]db.Desk{}, down: true}
	options := Options{Origins: []string{"http://localhost:3000"}, Compat: true, AllowOverlap: true, Desks: shelf}
	var opened struct {
		ID      string
		Updates [][]byte
	}

	first, url, tokens := startWithOptions(t, fixtureRepo{}, options)
	c, _ := joinSocket(t, url, issue(t, tokens, "a"))
	send(t, c, "desk", deskRequest{Action: "place"})
	read(t, c, "desks")
	if err := json.Unmarshal(read(t, c, "desk-open"), &opened); err != nil || opened.ID == "" {
		t.Fatalf("opened %+v, %v", opened, err)
	}
	read(t, c, "desk-seats")
	send(t, c, "desk-update", deskRequest{ID: opened.ID, Update: []byte("code")})
	send(t, c, "ping", map[string]int{"t": 1})
	read(t, c, "pong")
	shelf.Lock()
	shelf.down = false
	shelf.Unlock()
	first.Shutdown()

	second, url, tokens := startWithOptions(t, fixtureRepo{}, options)
	c, _ = joinSocket(t, url, issue(t, tokens, "a"))
	read(t, c, "desks")
	if err := json.Unmarshal(read(t, c, "desk-open"), &opened); err != nil || len(opened.Updates) != 1 || string(opened.Updates[0]) != "code" {
		t.Fatalf("after a restart opened %+v, %v", opened, err)
	}
	read(t, c, "desk-seats")
	send(t, c, "desk", deskRequest{Action: "remove", ID: opened.ID})
	read(t, c, "desks")
	second.Shutdown()
	if len(shelf.rows) != 0 {
		t.Fatalf("a removed desk is still stored: %v", shelf.rows)
	}
}

func TestOnlyDeskMessagesMayBeLarge(t *testing.T) {
	shelf := &deskShelf{rows: map[string]db.Desk{}}
	_, url, tokens := startWithOptions(t, fixtureRepo{}, Options{Origins: []string{"http://localhost:3000"}, Compat: true, AllowOverlap: true, Desks: shelf})
	c, _ := joinSocket(t, url, issue(t, tokens, "a"))
	send(t, c, "ping", map[string]string{"t": strings.Repeat("x", readLimit)})
	send(t, c, "ping", map[string]string{"t": "small"})
	if got := read(t, c, "pong"); !slices.Equal(got, []byte(`{"t":"small"}`)) {
		t.Fatalf("answered %d bytes", len(got))
	}
}
