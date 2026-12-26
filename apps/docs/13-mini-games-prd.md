# 13 — Mini-games PRD

**Status:** Removed · **Owner:** @itzraghavv · **Last updated:** 2026-12-26 · **Idea:** [07 #6](./07-feature-ideas.md)

**Removed on 2026-12-26** to keep the app small. The code is gone; this PRD stays as a record.

## 1. Goals

- Give people in a space something small to play together.
- Exercise per-game state machines inside the room goroutine, tick-based updates and server-side fairness.

## 2. Non-goals

- Saving results, rankings or game history, or earning pal experience from games.
- A quiz question editor, or placing tables in the space editor.
- Recording games in space replay.

## 3. Games

- **Tic-tac-toe table.** Two seats. The first seat is X and opens; a rematch swaps who opens. A player who takes a minute over a turn, stands up, walks away or disconnects loses, unless their leaving takes the table with them (section 4).
- **Quiz corner.** Up to eight players, five questions from a built-in bank, fifteen seconds each. A right answer scores 100 plus 10 for each whole second left. The answer is shown once everyone has answered or time is up.
- **Tag.** At least two players and 90 seconds. Touching the person who is *it* (the same tile or next to it) makes you it. Everyone has a three second head start, and nobody can be tagged straight back. Least time as it wins.

## 4. Rules

- Anyone in a space can set up a table on the tile they stand on: one each, four per space, never touching another table or in a private area. It disappears when they leave the space, which cancels any game on it without a result. They or the space owner can remove it.
- Players must stay within two tiles of their table.
- Entering a private area leaves a tag round.

## 5. Design

- All game state is in the room and is lost when the room closes or the service restarts. There is no migration.
- The client only asks: `game {action, game, id, cell, choice}`. The server checks turn, seat, reach and timing, and explains refused requests with an `error` coded `game-refused`, and sends the whole state as `games {stations, tag, serverTime}` on each change and on join.
- The right quiz answer is not sent until the question has closed.
- While playing tag, a player is limited to 7 steps a second (the client walks at about 6), so a modified client cannot outrun the others.
- A 500 ms room ticker drives the deadlines.

## 6. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| GAME-01 | P0 | The server decides every move, score and result. |
| GAME-02 | P0 | Quiz answers cannot be read before the question closes. |
| GAME-03 | P0 | Tables cannot stand in a private area, and tag does not reach into one. |
| GAME-04 | P0 | A game cannot be held up by someone who has gone. |
| GAME-05 | P1 | Tables and whoever is it are visible on the map. |

## 7. Acceptance criteria

- Unit tests cover each game's rules, timeouts, forfeits, the hidden answer and the tag speed limit.
- A browser test with two people finishes a board, answers a quiz question and runs a tag round.

## 8. Choices made without the owner, and open questions

- Tables are set up by players rather than placed by the space owner. Should the editor place permanent ones?
- The question bank is fixed and in English. Should owners write their own?
- Should wins count towards pals or a leaderboard?
