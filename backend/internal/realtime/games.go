package realtime

import (
	"encoding/json"
	"math/rand/v2"
	"slices"
	"strconv"
	"time"
)

// Mini-games live only in the room: nothing is stored, and the server decides
// every result. See apps/docs/13-mini-games-prd.md.
const (
	gameTicTacToe = "tictactoe"
	gameQuiz      = "quiz"
	gameTag       = "tag"

	stationWaiting = "waiting"
	stationPlaying = "playing"
	stationReveal  = "reveal"
	stationDone    = "done"

	maxStations = 4
	maxQuizzers = 8
	// gameReach is how far a player may stand from a table and stay in the game.
	gameReach = 2

	turnLimit     = time.Minute
	quizRounds    = 5
	answerLimit   = 15 * time.Second
	revealLimit   = 5 * time.Second
	tagLength     = 90 * time.Second
	tagImmunity   = 3 * time.Second
	tagStepRate   = 7 // steps per second; the client walks at about six
	tagStepBurst  = 4
	gameTickEvery = 500 * time.Millisecond
)

type gameRequest struct {
	Action string `json:"action"`
	Game   string `json:"game"`
	ID     string `json:"id"`
	Cell   *int   `json:"cell"`
	Choice *int   `json:"choice"`
}

func (g gameRequest) valid() bool {
	if len(g.ID) > 16 {
		return false
	}
	switch g.Action {
	case "place":
		return g.Game == gameTicTacToe || g.Game == gameQuiz
	case "sit", "leave", "remove", "start":
		return g.Game == gameTag || g.ID != ""
	case "mark":
		return g.ID != "" && g.Cell != nil && *g.Cell >= 0 && *g.Cell < 9
	case "answer":
		return g.ID != "" && g.Choice != nil && *g.Choice >= 0 && *g.Choice < 4
	}
	return false
}

// station is a table standing on a tile.
type station struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Owner string `json:"ownerId"`
	point
	Players  []string   `json:"players"`
	Status   string     `json:"status"`
	Deadline *time.Time `json:"deadline,omitempty"`
	// Winners is empty after a draw.
	Winners []string `json:"winners"`

	// Tic-tac-toe. Each cell holds a user ID. PlayerX outlasts their seat, so
	// the marks on a finished board do not change when they leave.
	Board   *[9]string `json:"board,omitempty"`
	Turn    string     `json:"turn,omitempty"`
	PlayerX string     `json:"playerX,omitempty"`

	// Quiz. Correct is only sent once nobody can answer any more.
	Question *quizView      `json:"question,omitempty"`
	Answered []string       `json:"answered,omitempty"`
	Correct  *int           `json:"correct,omitempty"`
	Scores   map[string]int `json:"scores,omitempty"`
	deck     []quizQuestion
	asked    int
	answers  map[string]quizAnswer
}

type quizView struct {
	Number  int       `json:"number"`
	Of      int       `json:"of"`
	Text    string    `json:"text"`
	Choices [4]string `json:"choices"`
}

type quizAnswer struct {
	choice, bonus int
}

// tagGame is the one game of tag a room can run.
type tagGame struct {
	Status   string     `json:"status"`
	Players  []string   `json:"players"`
	It       string     `json:"it,omitempty"`
	Deadline *time.Time `json:"deadline,omitempty"`
	// Seconds each player has been it, up to CountedAt. The fewest wins.
	Seconds   map[string]float64 `json:"seconds"`
	CountedAt time.Time          `json:"countedAt"`
	Winners   []string           `json:"winners"`

	immune map[string]time.Time
	steps  map[string]*bucket
}

type roomGames struct {
	stations []*station
	tag      *tagGame
	nextID   int
	dirty    bool
}

type gamesState struct {
	Stations   []*station `json:"stations"`
	Tag        *tagGame   `json:"tag"`
	ServerTime time.Time  `json:"serverTime"`
}

// gamesMessage encodes the state here and now: it shares pointers with the room,
// so the connection goroutine must not be the one to read them.
func (r *room) gamesMessage() message {
	state := gamesState{Stations: []*station{}, Tag: r.games.tag, ServerTime: r.now().UTC()}
	state.Stations = append(state.Stations, r.games.stations...)
	wire, _ := json.Marshal(state)
	return message{"games", json.RawMessage(wire)}
}

func (r *room) hasGames() bool { return len(r.games.stations) > 0 || r.games.tag != nil }

func (r *room) deadline(after time.Duration) *time.Time {
	t := r.now().Add(after).UTC()
	return &t
}

func (r *room) within(userID string, p point, reach int) bool {
	player, ok := r.players[userID]
	if !ok {
		return false
	}
	dx, dy := player.position.X-p.X, player.position.Y-p.Y
	return max(dx, -dx, dy, -dy) <= reach
}

func (r *room) findStation(id string) *station {
	for _, s := range r.games.stations {
		if s.ID == id {
			return s
		}
	}
	return nil
}

func (r *room) gameCommand(c *client, in gameRequest) {
	player, exists := r.players[c.UserID]
	if !exists || player.client != c {
		return
	}
	if in.Game == gameTag {
		r.tagCommand(c, player.position, in.Action)
		return
	}
	if in.Action == "place" {
		r.placeStation(c, player.position, in.Game)
		return
	}
	s := r.findStation(in.ID)
	if s == nil {
		return
	}
	if in.Action == "remove" {
		if s.Owner != c.UserID && !c.owner {
			return
		}
		r.games.stations = slices.DeleteFunc(r.games.stations, func(other *station) bool { return other == s })
		r.games.dirty = true
		return
	}
	seated := slices.Contains(s.Players, c.UserID)
	switch in.Action {
	case "sit":
		seats := 2
		if s.Kind == gameQuiz {
			seats = maxQuizzers
		}
		switch {
		case seated:
			return
		case len(s.Players) >= seats:
			r.refuse(c, "That table is full.")
			return
		case !r.within(c.UserID, s.point, gameReach):
			r.refuse(c, "Walk closer to the table first.")
			return
		}
		if s.Kind == gameTicTacToe && s.Status == stationDone {
			s.reset()
		}
		s.Players = append(s.Players, c.UserID)
		if s.Kind == gameTicTacToe && len(s.Players) == 2 {
			r.startBoard(s)
		}
	case "leave":
		if !seated {
			return
		}
		r.unseat(s, c.UserID)
	case "start":
		if !seated || s.Status == stationPlaying || s.Status == stationReveal {
			return
		}
		if s.Kind == gameTicTacToe {
			if len(s.Players) != 2 {
				return
			}
			// The other player opens the rematch.
			s.Players[0], s.Players[1] = s.Players[1], s.Players[0]
			r.startBoard(s)
		} else {
			r.startQuiz(s)
		}
	case "mark":
		if !seated || s.Kind != gameTicTacToe || s.Status != stationPlaying ||
			s.Turn != c.UserID || s.Board[*in.Cell] != "" {
			return
		}
		s.Board[*in.Cell] = c.UserID
		r.afterMark(s, c.UserID)
	case "answer":
		if !seated || s.Kind != gameQuiz || s.Status != stationPlaying {
			return
		}
		if _, done := s.answers[c.UserID]; done {
			return
		}
		s.answers[c.UserID] = quizAnswer{*in.Choice, int(s.Deadline.Sub(r.now()) / time.Second)}
		s.Answered = append(s.Answered, c.UserID)
		if len(s.Answered) == len(s.Players) {
			r.reveal(s)
		}
	}
	r.games.dirty = true
}

// refuse tells one player why nothing happened.
func (r *room) refuse(c *client, reason string) {
	if !r.send(c, message{"error", map[string]string{"code": "game-refused", "message": reason}}) {
		r.leave(c)
	}
}

func (r *room) placeStation(c *client, at point, kind string) {
	userID := c.UserID
	if r.grid.areas[at] != "" {
		r.refuse(c, "Tables cannot go in a private area.")
		return
	}
	for _, s := range r.games.stations {
		dx, dy := s.X-at.X, s.Y-at.Y
		if s.Owner == userID {
			r.refuse(c, "You already have a table here. Remove it first.")
			return
		}
		if max(dx, -dx, dy, -dy) <= 1 {
			r.refuse(c, "That is too close to another table.")
			return
		}
	}
	if len(r.games.stations) >= maxStations {
		r.refuse(c, "This space already has four tables.")
		return
	}
	r.games.nextID++
	s := &station{ID: "g" + strconv.Itoa(r.games.nextID), Kind: kind, Owner: userID, point: at}
	s.reset()
	s.Players = []string{userID}
	r.games.stations = append(r.games.stations, s)
	r.games.dirty = true
}

// reset returns a station to waiting, keeping who is seated.
func (s *station) reset() {
	s.Status, s.Winners, s.Deadline, s.Turn, s.PlayerX = stationWaiting, []string{}, nil, "", ""
	s.Board, s.Question, s.Answered, s.Correct, s.Scores = nil, nil, nil, nil, nil
	s.deck, s.answers, s.asked = nil, nil, 0
}

func (r *room) startBoard(s *station) {
	s.reset()
	s.Status, s.Board, s.Turn, s.PlayerX = stationPlaying, &[9]string{}, s.Players[0], s.Players[0]
	s.Deadline = r.deadline(turnLimit)
}

var winningLines = [8][3]int{{0, 1, 2}, {3, 4, 5}, {6, 7, 8}, {0, 3, 6}, {1, 4, 7}, {2, 5, 8}, {0, 4, 8}, {2, 4, 6}}

func (r *room) afterMark(s *station, userID string) {
	for _, line := range winningLines {
		if s.Board[line[0]] == userID && s.Board[line[1]] == userID && s.Board[line[2]] == userID {
			s.finish(userID)
			return
		}
	}
	if !slices.Contains(s.Board[:], "") {
		s.finish()
		return
	}
	s.Turn = s.other(userID)
	s.Deadline = r.deadline(turnLimit)
}

func (s *station) other(userID string) string {
	for _, id := range s.Players {
		if id != userID {
			return id
		}
	}
	return ""
}

func (s *station) finish(winners ...string) {
	s.Status, s.Turn, s.Deadline = stationDone, "", nil
	s.Winners = append([]string{}, winners...)
}

// unseat removes a player. Leaving a board mid-game hands the win to the other.
// A finished game keeps its result.
func (r *room) unseat(s *station, userID string) {
	if s.Kind == gameTicTacToe && s.Status == stationPlaying {
		s.finish(s.other(userID))
	}
	s.Players = slices.DeleteFunc(s.Players, func(id string) bool { return id == userID })
	if s.Kind == gameQuiz && s.Status != stationDone {
		delete(s.Scores, userID)
		delete(s.answers, userID)
		s.Answered = slices.DeleteFunc(s.Answered, func(id string) bool { return id == userID })
		switch {
		case len(s.Players) == 0:
			s.reset()
		case s.Status == stationPlaying && len(s.Answered) == len(s.Players):
			r.reveal(s)
		}
	}
	r.games.dirty = true
}

func (r *room) startQuiz(s *station) {
	s.reset()
	for _, i := range rand.Perm(len(quizBank))[:quizRounds] {
		s.deck = append(s.deck, quizBank[i].shuffled())
	}
	s.Scores = make(map[string]int, len(s.Players))
	r.ask(s)
}

func (r *room) ask(s *station) {
	q := s.deck[s.asked]
	s.asked++
	s.Status, s.Correct, s.Answered = stationPlaying, nil, []string{}
	s.answers = make(map[string]quizAnswer)
	s.Question = &quizView{s.asked, len(s.deck), q.text, q.choices}
	s.Deadline = r.deadline(answerLimit)
}

// reveal closes the question and scores it: 100 for a right answer, and 10 for
// each whole second left.
func (r *room) reveal(s *station) {
	correct := s.deck[s.asked-1].correct
	for _, id := range s.Players {
		if answer, ok := s.answers[id]; ok && answer.choice == correct {
			s.Scores[id] += 100 + 10*answer.bonus
		}
	}
	s.Status, s.Correct, s.Deadline = stationReveal, &correct, r.deadline(revealLimit)
}

func (r *room) endQuiz(s *station) {
	best := 0
	for _, score := range s.Scores {
		best = max(best, score)
	}
	var winners []string
	for _, id := range s.Players {
		if best > 0 && s.Scores[id] == best {
			winners = append(winners, id)
		}
	}
	s.finish(winners...)
}

func (r *room) tagCommand(c *client, at point, action string) {
	t, userID := r.games.tag, c.UserID
	switch action {
	case "sit":
		// Private areas stay out of games, and a round cannot be joined halfway.
		switch {
		case r.grid.areas[at] != "":
			r.refuse(c, "Leave the private area to play tag.")
			return
		case t != nil && t.Status == stationPlaying:
			r.refuse(c, "Wait for this round of tag to end.")
			return
		case t != nil && t.Status == stationWaiting && slices.Contains(t.Players, userID):
			return
		}
		if t == nil || t.Status == stationDone {
			t = &tagGame{Status: stationWaiting, Players: []string{}, Seconds: map[string]float64{}, Winners: []string{}}
			r.games.tag = t
		}
		t.Players = append(t.Players, userID)
	case "leave":
		if t == nil || t.Status == stationDone || !slices.Contains(t.Players, userID) {
			return
		}
		r.dropTagger(userID)
	case "start":
		if t == nil || t.Status != stationWaiting || len(t.Players) < 2 || !slices.Contains(t.Players, userID) {
			return
		}
		now := r.now()
		t.Status, t.Deadline, t.CountedAt = stationPlaying, r.deadline(tagLength), now.UTC()
		t.It = t.Players[rand.IntN(len(t.Players))]
		t.immune, t.steps = map[string]time.Time{}, map[string]*bucket{}
		for _, id := range t.Players {
			t.Seconds[id] = 0
			t.immune[id] = now.Add(tagImmunity) // A head start for everyone.
			b := newBucket(tagStepRate, tagStepBurst)
			b.at = now
			t.steps[id] = &b
		}
	default:
		return
	}
	r.games.dirty = true
}

// countTag adds the time since the last count to whoever is it.
func (r *room) countTag() {
	t := r.games.tag
	now := r.now()
	if t.Status == stationPlaying && t.It != "" {
		if now.After(*t.Deadline) {
			now = *t.Deadline
		}
		t.Seconds[t.It] += now.Sub(t.CountedAt).Seconds()
		t.CountedAt = now.UTC()
	}
}

// dropTagger takes someone out of a round that has not finished.
func (r *room) dropTagger(userID string) {
	t := r.games.tag
	r.countTag()
	t.Players = slices.DeleteFunc(t.Players, func(id string) bool { return id == userID })
	delete(t.Seconds, userID)
	r.games.dirty = true
	switch {
	case len(t.Players) == 0:
		r.games.tag = nil
	case t.Status == stationPlaying && len(t.Players) == 1:
		r.endTag()
	case t.It == userID:
		t.It = t.Players[rand.IntN(len(t.Players))]
		t.immune[t.It] = time.Time{}
	}
}

func (r *room) endTag() {
	t := r.games.tag
	r.countTag()
	best := -1.0
	for _, id := range t.Players {
		if best < 0 || t.Seconds[id] < best {
			best = t.Seconds[id]
		}
	}
	t.Winners = []string{}
	for _, id := range t.Players {
		if t.Seconds[id] == best {
			t.Winners = append(t.Winners, id)
		}
	}
	t.Status, t.It, t.Deadline = stationDone, "", nil
	r.games.dirty = true
}

// catch passes "it" on to anyone it is touching.
func (r *room) catch() {
	t := r.games.tag
	it, ok := r.players[t.It]
	now := r.now()
	if !ok || now.Before(t.immune[t.It]) {
		return
	}
	for _, id := range t.Players {
		if id == t.It || now.Before(t.immune[id]) || !r.within(id, it.position, 1) {
			continue
		}
		r.countTag()
		t.immune[t.It] = now.Add(tagImmunity) // No tagging straight back.
		t.It = id
		r.games.dirty = true
		return
	}
}

// allowStep holds people playing tag to walking speed, so a modified client
// cannot outrun everyone at the general movement limit.
func (r *room) allowStep(userID string) bool {
	t := r.games.tag
	if t == nil || t.Status != stationPlaying {
		return true
	}
	steps := t.steps[userID]
	return steps == nil || steps.allow(r.now())
}

// settleGames applies what follows from where people now stand and what time it
// is, then tells the room if anything changed. It runs after every room command.
func (r *room) settleGames() {
	if !r.hasGames() && !r.games.dirty {
		return
	}
	now := r.now()
	due := func(deadline *time.Time) bool { return deadline != nil && !now.Before(*deadline) }

	r.games.stations = slices.DeleteFunc(r.games.stations, func(s *station) bool {
		// A table goes with whoever set it up, or when the layout takes its tile.
		_, present := r.players[s.Owner]
		gone := !present || !r.grid.free(s.point) || r.grid.areas[s.point] != ""
		r.games.dirty = r.games.dirty || gone
		return gone
	})
	for _, s := range r.games.stations {
		for _, id := range slices.Clone(s.Players) {
			if !r.within(id, s.point, gameReach) {
				r.unseat(s, id)
			}
		}
		if !due(s.Deadline) {
			continue
		}
		switch {
		case s.Kind == gameTicTacToe:
			s.finish(s.other(s.Turn))
		case s.Status == stationPlaying:
			r.reveal(s)
		case s.asked < len(s.deck):
			r.ask(s)
		default:
			r.endQuiz(s)
		}
		r.games.dirty = true
	}

	if t := r.games.tag; t != nil && t.Status == stationDone {
		// The result stays while anyone who played is still here.
		if !slices.ContainsFunc(t.Players, func(id string) bool { _, present := r.players[id]; return present }) {
			r.games.tag = nil
			r.games.dirty = true
		}
	} else if t != nil {
		for _, id := range slices.Clone(t.Players) {
			player, present := r.players[id]
			if !present || r.grid.areas[player.position] != "" {
				r.dropTagger(id)
			}
		}
	}
	if t := r.games.tag; t != nil && t.Status == stationPlaying {
		if due(t.Deadline) {
			r.endTag()
		} else {
			r.catch()
		}
	}

	if r.games.dirty {
		r.games.dirty = false
		r.broadcast("", r.gamesMessage())
	}
}
