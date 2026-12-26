package realtime

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

type gameRoom struct {
	*room
	now time.Time
}

func newGameRoom() *gameRoom {
	g := &gameRoom{room: newRoom(false), now: time.Date(2026, 1, 5, 9, 0, 0, 0, time.UTC)}
	g.grid = grid{width: 20, height: 20, blocked: make([]bool, 400), areas: map[point]string{{9, 9}: "quiet"}}
	g.room.now = func() time.Time { return g.now }
	return g
}

func (g *gameRoom) enter(id string, x, y int) *client {
	c := newClient()
	c.identity = identity{UserID: id, Username: id}
	g.players[id] = participant{client: c, position: point{x, y}}
	return c
}

func (g *gameRoom) at(id string, x, y int) {
	p := g.players[id]
	p.position = point{x, y}
	g.players[id] = p
	g.settleGames()
}

func (g *gameRoom) do(c *client, in gameRequest) {
	g.gameCommand(c, in)
	g.settleGames()
}

func (g *gameRoom) wait(d time.Duration) {
	g.now = g.now.Add(d)
	g.settleGames()
}

func cell(i int) *int { return &i }

func (g *gameRoom) board(t *testing.T) (*station, *client, *client) {
	t.Helper()
	ada, bob := g.enter("ada", 2, 2), g.enter("bob", 3, 2)
	g.do(ada, gameRequest{Action: "place", Game: gameTicTacToe})
	s := g.games.stations[0]
	g.do(bob, gameRequest{Action: "sit", ID: s.ID})
	if s.Status != stationPlaying || s.Turn != "ada" {
		t.Fatalf("not started: %+v", s)
	}
	return s, ada, bob
}

func TestTicTacToe(t *testing.T) {
	g := newGameRoom()
	s, ada, bob := g.board(t)
	mark := func(c *client, i int) { g.do(c, gameRequest{Action: "mark", ID: s.ID, Cell: cell(i)}) }
	mark(bob, 0) // Out of turn.
	mark(ada, 0)
	mark(bob, 0) // Taken.
	if s.Board[0] != "ada" || s.Turn != "bob" {
		t.Fatalf("board: %v, turn %s", s.Board, s.Turn)
	}
	mark(bob, 3)
	mark(ada, 1)
	mark(bob, 4)
	mark(ada, 2)
	if s.Status != stationDone || strings.Join(s.Winners, ",") != "ada" {
		t.Fatalf("result: %s %v", s.Status, s.Winners)
	}
	if s.PlayerX != "ada" {
		t.Fatalf("X is %q", s.PlayerX)
	}
	g.do(bob, gameRequest{Action: "start", ID: s.ID})
	if s.Status != stationPlaying || s.PlayerX != "bob" || s.Turn != "bob" || s.Board[0] != "" {
		t.Fatalf("rematch: %+v", s)
	}
}

func TestTicTacToeForfeits(t *testing.T) {
	g := newGameRoom()
	s, _, _ := g.board(t)
	g.at("bob", 8, 2) // Walked away.
	if s.Status != stationDone || strings.Join(s.Winners, ",") != "ada" || len(s.Players) != 1 {
		t.Fatalf("walking away: %+v", s)
	}

	g = newGameRoom()
	s, _, _ = g.board(t)
	g.wait(turnLimit)
	if s.Status != stationDone || strings.Join(s.Winners, ",") != "bob" {
		t.Fatalf("slow turn: %+v", s)
	}
	g.at("ada", 15, 15)
	if s.PlayerX != "ada" {
		t.Fatal("X changed hands when they stood up")
	}
	delete(g.players, "ada")
	g.settleGames()
	if len(g.games.stations) != 0 {
		t.Fatal("a table stays after its owner leaves")
	}
}

func TestStationPlacement(t *testing.T) {
	g := newGameRoom()
	ada, bob := g.enter("ada", 9, 9), g.enter("bob", 3, 3)
	g.do(ada, gameRequest{Action: "place", Game: gameQuiz})
	if len(g.games.stations) != 0 {
		t.Fatal("placed in a private area")
	}
	g.do(ada, gameRequest{Action: "sit", Game: gameTag})
	for range 2 {
		if msg := <-ada.out; msg.Type != "error" || g.games.tag != nil {
			t.Fatalf("refusal not explained: %+v", msg)
		}
	}
	g.at("ada", 4, 3)
	g.do(bob, gameRequest{Action: "place", Game: gameQuiz})
	g.do(ada, gameRequest{Action: "place", Game: gameQuiz})
	g.do(bob, gameRequest{Action: "remove", ID: "g1"})
	if len(g.games.stations) != 0 {
		t.Fatalf("tables may not touch: %d", len(g.games.stations))
	}
}

func TestQuizHidesAnswersAndScores(t *testing.T) {
	g := newGameRoom()
	ada, bob := g.enter("ada", 2, 2), g.enter("bob", 3, 2)
	g.do(ada, gameRequest{Action: "place", Game: gameQuiz})
	s := g.games.stations[0]
	g.do(bob, gameRequest{Action: "sit", ID: s.ID})
	g.do(ada, gameRequest{Action: "start", ID: s.ID})
	for round := range quizRounds {
		right := s.deck[round].correct
		wrong := (right + 1) % 4
		g.wait(5 * time.Second)
		g.do(ada, gameRequest{Action: "answer", ID: s.ID, Choice: &right})
		wire, _ := json.Marshal(g.gamesMessage())
		if strings.Contains(string(wire), `"correct"`) {
			t.Fatalf("answer leaked: %s", wire)
		}
		g.do(ada, gameRequest{Action: "answer", ID: s.ID, Choice: &wrong}) // Only once.
		g.do(bob, gameRequest{Action: "answer", ID: s.ID, Choice: &wrong})
		if s.Status != stationReveal || *s.Correct != right {
			t.Fatalf("round %d not revealed: %+v", round, s)
		}
		g.wait(revealLimit)
	}
	if s.Status != stationDone || s.Scores["ada"] != 5*200 || s.Scores["bob"] != 0 || strings.Join(s.Winners, ",") != "ada" {
		t.Fatalf("result: %s %v %v", s.Status, s.Scores, s.Winners)
	}
	g.at("ada", 15, 15)
	if len(s.Players) != 1 || s.Scores["ada"] != 5*200 || strings.Join(s.Winners, ",") != "ada" {
		t.Fatalf("walking away changed the result: %+v", s)
	}
}

func TestQuizTimesOut(t *testing.T) {
	g := newGameRoom()
	ada := g.enter("ada", 2, 2)
	g.do(ada, gameRequest{Action: "place", Game: gameQuiz})
	s := g.games.stations[0]
	g.do(ada, gameRequest{Action: "start", ID: s.ID})
	for range quizRounds {
		g.wait(answerLimit)
		g.wait(revealLimit)
	}
	if s.Status != stationDone || len(s.Winners) != 0 {
		t.Fatalf("result: %s %v", s.Status, s.Winners)
	}
}

func TestTag(t *testing.T) {
	g := newGameRoom()
	clients := map[string]*client{"ada": g.enter("ada", 0, 0), "bob": g.enter("bob", 10, 0), "cy": g.enter("cy", 0, 10)}
	for _, id := range []string{"ada", "bob", "cy"} {
		g.do(clients[id], gameRequest{Action: "sit", Game: gameTag})
	}
	g.do(clients["ada"], gameRequest{Action: "start", Game: gameTag})
	tag := g.games.tag
	it := tag.It
	others := []string{}
	for _, id := range tag.Players {
		if id != it {
			others = append(others, id)
		}
	}
	here := g.players[it].position
	g.at(others[0], here.X+1, here.Y+1)
	if tag.It != it {
		t.Fatal("tagged during the head start")
	}
	g.wait(tagImmunity)
	if tag.It != others[0] {
		t.Fatalf("touching did not tag: %s", tag.It)
	}
	g.wait(time.Second)
	if tag.It != others[0] {
		t.Fatal("tagged straight back")
	}
	// Entering a private area leaves the round, and someone else becomes it.
	g.at(others[0], 9, 9)
	if len(tag.Players) != 2 || tag.It == others[0] || tag.It == "" {
		t.Fatalf("private area: %+v", tag)
	}
	g.wait(tagLength)
	if tag.Status != stationDone || len(tag.Winners) == 0 {
		t.Fatalf("round did not end: %+v", tag)
	}
	winners := strings.Join(tag.Winners, ",")
	delete(g.players, tag.Winners[0])
	g.settleGames()
	if g.games.tag != tag || strings.Join(tag.Winners, ",") != winners {
		t.Fatal("the winner leaving changed the result")
	}
	clear(g.players)
	g.settleGames()
	if g.games.tag != nil {
		t.Fatal("the result outlived everyone who played")
	}
}

func TestTagLimitsSpeed(t *testing.T) {
	g := newGameRoom()
	ada, bob := g.enter("ada", 0, 0), g.enter("bob", 10, 10)
	g.do(ada, gameRequest{Action: "sit", Game: gameTag})
	g.do(bob, gameRequest{Action: "sit", Game: gameTag})
	g.do(ada, gameRequest{Action: "start", Game: gameTag})
	for x := range 10 {
		g.move(ada, point{x + 1, 0})
	}
	if got := g.players["ada"].position.X; got != tagStepBurst {
		t.Fatalf("moved %d tiles at once", got)
	}
}

func TestWebSocketGames(t *testing.T) {
	_, url, tokens := startFixture(t)
	a, _ := joinSocket(t, url, issue(t, tokens, "a"))
	send(t, a, "game", gameRequest{Action: "place", Game: gameQuiz})
	if got := string(read(t, a, "games")); !strings.Contains(got, `"kind":"quiz"`) {
		t.Fatalf("games: %s", got)
	}
	b, _ := joinSocket(t, url, issue(t, tokens, "b"))
	read(t, b, "games")
}
