package realtime

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

const (
	maxDesks = 10
	// A desk's document is a log of Yjs updates that the server stores and relays
	// without decoding. Past either of the compact thresholds it asks an editor,
	// who can merge them, for a snapshot.
	compactEntries = 100
	compactBytes   = 64 << 10
	maxDeskBytes   = 256 << 10
	maxCursorBytes = 4 << 10
	// deskReadLimit fits a base64 snapshot of a full desk.
	deskReadLimit = 384 << 10
)

// DeskStore keeps desks and their documents. Desks are off without it.
type DeskStore interface {
	ListDesks(context.Context, string) ([]db.Desk, error)
	DeleteDesk(context.Context, string) error
	// SaveDesk creates the desk if it is not stored yet.
	SaveDesk(context.Context, db.SaveDeskParams) error
}

type desk struct {
	id      string
	at      point
	updates [][]byte
	size    int
	// version counts changes and saved is the last version known to be stored.
	version, saved int
	saving         bool
	// compactor is who was asked to replace the first compactSeq updates.
	compactor  *client
	compactSeq int
}

type roomDesks struct {
	list []*desk
	// seats maps a user to the desk they are at.
	seats  map[string]string
	remove func(id string)
	// save calls done, back in the room, with whether it worked.
	save func(id string, at point, updates [][]byte, done func(ok bool))
}

type deskView struct {
	ID string `json:"id"`
	point
}

type deskRequest struct {
	Action string `json:"action"`
	ID     string `json:"id"`
	Update []byte `json:"update"`
	State  []byte `json:"state"`
	Seq    int    `json:"seq"`
}

func (d *desk) replace(updates [][]byte) {
	d.updates, d.size = updates, 0
	for _, update := range updates {
		d.size += len(update)
	}
}

func (r *room) findDesk(id string) *desk {
	for _, d := range r.desks.list {
		if d.id == id {
			return d
		}
	}
	return nil
}

// deskAt is the desk someone standing on p can use: the closest one that they are
// on or next to, on the same side of any private area wall.
func (r *room) deskAt(p point) string {
	id, best := "", 3 // A diagonal neighbour is 2 away.
	for _, d := range r.desks.list {
		dx, dy := abs(d.at.X-p.X), abs(d.at.Y-p.Y)
		if dx <= 1 && dy <= 1 && dx+dy < best && r.grid.areas[d.at] == r.grid.areas[p] {
			id, best = d.id, dx+dy
		}
	}
	return id
}

func (r *room) atDesk(id string) []string {
	users := []string{}
	for userID, at := range r.desks.seats {
		if at == id {
			users = append(users, userID)
		}
	}
	slices.Sort(users)
	return users
}

func (r *room) deskList() message {
	views := []deskView{}
	for _, d := range r.desks.list {
		views = append(views, deskView{d.id, d.at})
	}
	return message{"desks", map[string]any{"desks": views}}
}

func deskOpen(id string, updates [][]byte) message {
	if updates == nil {
		updates = [][]byte{}
	}
	return message{"desk-open", map[string]any{"id": id, "updates": updates}}
}

// syncDesks follows everyone's position after each command, sending a desk's
// document to those who arrive and closing it for those who walk away.
func (r *room) syncDesks() {
	if len(r.desks.list) == 0 && len(r.desks.seats) == 0 {
		return
	}
	changed := make(map[string]bool)
	for userID, id := range r.desks.seats {
		if _, here := r.players[userID]; !here {
			delete(r.desks.seats, userID)
			changed[id] = true
		}
	}
	for userID, player := range r.players {
		old, want := r.desks.seats[userID], r.deskAt(player.position)
		if old == want {
			continue
		}
		if old != "" {
			changed[old] = true
		}
		var updates [][]byte
		if want == "" {
			delete(r.desks.seats, userID)
		} else {
			r.desks.seats[userID] = want
			changed[want] = true
			updates = slices.Clone(r.findDesk(want).updates)
		}
		r.sendTo([]string{userID}, deskOpen(want, updates))
	}
	for id := range changed {
		d := r.findDesk(id)
		if d == nil {
			continue
		}
		users := r.atDesk(id)
		if len(users) == 0 {
			r.saveDesk(d)
			continue
		}
		r.sendTo(users, message{"desk-seats", map[string]any{"id": id, "users": users}})
	}
}

// saveDesk stores a desk's changes. After a failure the next save tries again.
func (r *room) saveDesk(d *desk) {
	if r.desks.save == nil || d.saving || d.saved == d.version {
		return
	}
	version := d.version
	d.saving = true
	r.desks.save(d.id, d.at, slices.Clone(d.updates), func(ok bool) {
		d.saving = false
		if ok {
			d.saved = version
		}
	})
}

func (r *room) saveDesks() {
	for _, d := range r.desks.list {
		r.saveDesk(d)
	}
}

// saveDesksNow is for a stopping room, which will not hear how a running save ends.
func (r *room) saveDesksNow() {
	for _, d := range r.desks.list {
		d.saving = false
	}
	r.saveDesks()
}

func (r *room) unsavedDesks() bool {
	return slices.ContainsFunc(r.desks.list, func(d *desk) bool { return d.saved != d.version })
}

// seatedDesk returns the desk c is at, if it is the one they named.
func (r *room) seatedDesk(c *client, id string) *desk {
	if player, exists := r.players[c.UserID]; !exists || player.client != c || r.desks.seats[c.UserID] != id {
		return nil
	}
	return r.findDesk(id)
}

func (r *room) relayDesk(c *client, d *desk, msg message) {
	r.sendTo(slices.DeleteFunc(r.atDesk(d.id), func(id string) bool { return id == c.UserID }), msg)
}

// resyncDesk replaces a client's copy after one of its changes was refused.
func (r *room) resyncDesk(c *client, id string) {
	if d := r.seatedDesk(c, id); d != nil {
		r.sendTo([]string{c.UserID}, deskOpen(d.id, slices.Clone(d.updates)))
	}
}

func (r *room) compact(c *client, d *desk) {
	// Ask again only once whoever was asked has left the desk.
	if asked := d.compactor; asked != nil && r.players[asked.UserID].client == asked && r.desks.seats[asked.UserID] == d.id {
		return
	}
	d.compactor, d.compactSeq = c, len(d.updates)
	r.sendTo([]string{c.UserID}, message{"desk-compact", map[string]any{"id": d.id, "seq": d.compactSeq}})
}

func (r *room) editDesk(c *client, in deskRequest) {
	d := r.seatedDesk(c, in.ID)
	if d == nil || len(in.Update) == 0 {
		return
	}
	if d.size+len(in.Update) > maxDeskBytes {
		r.resyncDesk(c, d.id)
		r.compact(c, d)
		return
	}
	d.updates = append(d.updates, in.Update)
	d.size += len(in.Update)
	d.version++
	r.relayDesk(c, d, message{"desk-update", map[string]any{"id": d.id, "update": in.Update}})
	if len(d.updates) > compactEntries || (d.size > compactBytes && len(d.updates) > compactEntries/5) {
		r.compact(c, d)
	}
}

func (r *room) snapshotDesk(c *client, in deskRequest) {
	d := r.seatedDesk(c, in.ID)
	if d == nil || d.compactor != c || in.Seq != d.compactSeq {
		return
	}
	d.compactor = nil
	if len(in.State) == 0 || len(in.State) > maxDeskBytes {
		return
	}
	d.replace(append([][]byte{in.State}, d.updates[in.Seq:]...))
	d.version++
}

func (r *room) deskCursor(c *client, in deskRequest) {
	if d := r.seatedDesk(c, in.ID); d != nil && len(in.State) > 0 && len(in.State) <= maxCursorBytes {
		r.relayDesk(c, d, message{"desk-cursor", map[string]any{"id": d.id, "state": in.State}})
	}
}

// manageDesk places a desk under the owner's feet, or removes one.
func (r *room) manageDesk(c *client, in deskRequest) {
	player, exists := r.players[c.UserID]
	if !exists || player.client != c || !c.owner || r.desks.save == nil {
		return
	}
	switch in.Action {
	case "place":
		taken := slices.ContainsFunc(r.desks.list, func(d *desk) bool { return d.at == player.position })
		if taken || len(r.desks.list) >= maxDesks {
			return
		}
		d := &desk{id: service.ID(), at: player.position, version: 1}
		r.desks.list = append(r.desks.list, d)
		r.saveDesk(d)
	case "remove":
		if r.findDesk(in.ID) == nil {
			return
		}
		r.desks.list = slices.DeleteFunc(r.desks.list, func(d *desk) bool { return d.id == in.ID })
		r.desks.remove(in.ID)
	default:
		return
	}
	r.broadcast("", r.deskList())
}

func (s *Server) bindDesks(r *room, spaceID string) {
	store := s.options.Desks
	if store == nil {
		return
	}
	r.desks.remove = func(id string) {
		s.later(func(ctx context.Context) error { return store.DeleteDesk(ctx, id) })
	}
	r.desks.save = func(id string, at point, updates [][]byte, done func(bool)) {
		queued := s.later(func(ctx context.Context) error {
			err := store.SaveDesk(ctx, db.SaveDeskParams{
				ID: id, SpaceID: spaceID, X: int32(at.X), Y: int32(at.Y), Updates: updates,
			})
			r.call(s.ctx, func() { done(err == nil) })
			return err
		})
		if !queued {
			done(false)
		}
	}
}

// loadDesks restores a space's desks into a new room. Failing to must not block joining.
func (s *Server) loadDesks(ctx context.Context, r *room, spaceID string) {
	if s.options.Desks == nil {
		return
	}
	rows, err := s.options.Desks.ListDesks(ctx, spaceID)
	if err != nil {
		s.log.Warn("could not load desks", "space_id", spaceID, "error", err)
		return
	}
	for _, row := range rows {
		d := &desk{id: row.ID, at: point{int(row.X), int(row.Y)}}
		d.replace(row.Updates)
		r.desks.list = append(r.desks.list, d)
	}
}

func (s *Server) deskMessage(r *room, c *client, msg inbound, edits, cursors *bucket) {
	var in deskRequest
	if s.options.Desks == nil || json.Unmarshal(msg.Payload, &in) != nil {
		return
	}
	switch msg.Type {
	case "desk":
		if edits.allow(time.Now()) {
			r.call(s.ctx, func() { r.manageDesk(c, in) })
		}
	case "desk-update":
		if edits.allow(time.Now()) {
			r.call(s.ctx, func() { r.editDesk(c, in) })
		} else {
			r.call(s.ctx, func() { r.resyncDesk(c, in.ID) })
		}
	case "desk-snapshot":
		if edits.allow(time.Now()) {
			r.call(s.ctx, func() { r.snapshotDesk(c, in) })
		}
	case "desk-cursor":
		if cursors.allow(time.Now()) {
			r.call(s.ctx, func() { r.deskCursor(c, in) })
		}
	}
}
