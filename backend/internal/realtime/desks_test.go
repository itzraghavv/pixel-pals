package realtime

import (
	"bytes"
	"testing"
)

func deskRoom(t *testing.T) (*room, map[string]*client, *[][]byte) {
	t.Helper()
	r := newRoom(false)
	r.grid = grid{width: 6, height: 1, blocked: make([]bool, 6)}
	saved := new([][]byte)
	r.desks.create = func(string, point) {}
	r.desks.remove = func(string) {}
	r.desks.save = func(_ string, updates [][]byte) { *saved = updates }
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
