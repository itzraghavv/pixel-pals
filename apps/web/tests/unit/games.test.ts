import { describe, expect, it } from "vitest";
import {
  gamesFrom,
  markOf,
  secondsAsIt,
  secondsLeft,
  withinReach,
  type Station,
} from "../../lib/world/games";

const station: Station = {
  id: "g1",
  kind: "tictactoe",
  ownerId: "ada",
  x: 3,
  y: 3,
  players: ["ada", "bob"],
  status: "playing",
  winners: [],
  deadline: "2026-01-05T09:01:00Z",
};

describe("games", () => {
  it("moves deadlines onto this device's clock", () => {
    const now = Date.parse("2026-01-05T12:00:00Z");
    const games = gamesFrom(
      { stations: [station], tag: null, serverTime: "2026-01-05T09:00:00Z" },
      now,
    );
    expect(games.tag).toBeNull();
    expect(secondsLeft(games.stations[0]!.endsAt!, now)).toBe(60);
    expect(secondsLeft(games.stations[0]!.endsAt!, now + 90_000)).toBe(0);
  });

  it("counts up for whoever is it, until the round ends", () => {
    const now = Date.parse("2026-01-05T12:00:00Z");
    const { tag } = gamesFrom(
      {
        stations: [],
        tag: {
          status: "playing",
          players: ["ada", "bob"],
          it: "bob",
          seconds: { ada: 4, bob: 2 },
          countedAt: "2026-01-05T08:59:50Z",
          deadline: "2026-01-05T09:00:30Z",
          winners: [],
        },
        serverTime: "2026-01-05T09:00:00Z",
      },
      now,
    );
    expect(secondsAsIt(tag!, "bob", now + 5000)).toBe(17);
    expect(secondsAsIt(tag!, "bob", now + 60_000)).toBe(42);
    expect(secondsAsIt(tag!, "ada", now + 5000)).toBe(4);
  });

  it("gives the first seat X and limits reach to two tiles", () => {
    expect(markOf(station, "ada")).toBe("X");
    expect(markOf(station, "bob")).toBe("O");
    const left = { ...station, playerX: "ada", players: ["bob"] };
    expect(markOf(left, "ada")).toBe("X");
    expect(markOf(left, "bob")).toBe("O");
    expect(withinReach({ x: 5, y: 1 }, station)).toBe(true);
    expect(withinReach({ x: 6, y: 3 }, station)).toBe(false);
  });
});
