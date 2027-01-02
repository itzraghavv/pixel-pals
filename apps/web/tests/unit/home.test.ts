import { describe, expect, it } from "vitest";
import {
  FURNITURE,
  LINES,
  LOOKS,
  ROLES,
  ROOM,
  SCENES,
  SPOTS,
  YOUR_SPOTS,
  clockText,
  inEarshot,
  isDark,
  lookAt,
  progressOf,
} from "../../lib/home/day";
import { EMPTY, outcomeOf, play, type Mark } from "../../lib/home/tictactoe";
import { Grid } from "../../lib/world/grid";

const scenes = Array.from({ length: SCENES }, (_, scene) => scene);

describe("the day on the home page", () => {
  it("rests on a scene while it fills the screen and moves between them", () => {
    expect(progressOf([0, 1400, 2800], 800)).toBe(0);
    expect(progressOf([-600, 800, 2200], 800)).toBe(0);
    expect(progressOf([-1000, 400, 1800], 800)).toBe(0.5);
    expect(progressOf([-2800, -1400, 0], 800)).toBe(2);
  });

  it("matches each scene's look exactly when it rests on it", () => {
    for (const scene of scenes) expect(lookAt(scene)).toEqual(LOOKS[scene]);
  });

  it("shows the time in five minute steps and wraps at midnight", () => {
    expect([8, 12, 17.5, 22, 24, 32].map(clockText)).toEqual([
      "8:00",
      "12:00",
      "17:30",
      "22:00",
      "0:00",
      "8:00",
    ]);
    expect(clockText(8.04)).toBe("8:00");
  });

  it("uses white text only at night", () => {
    expect(LOOKS.map((look) => isDark(look.ground))).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  it("stands everyone on their own free tile, and lets you walk between scenes", () => {
    for (const scene of scenes) {
      const people = ROLES.map((role) => SPOTS[role][scene]!);
      const room = new Grid(ROOM.width, ROOM.height, FURNITURE);
      const tiles = [...people, YOUR_SPOTS[scene]!];
      for (const tile of tiles) expect(room.free(tile)).toBe(true);
      expect(new Set(tiles.map(({ x, y }) => `${x},${y}`)).size).toBe(6);

      const busy = new Grid(ROOM.width, ROOM.height, [
        ...FURNITURE,
        ...people.map(({ x, y }) => ({ x, y, width: 1, height: 1 })),
      ]);
      const before = YOUR_SPOTS[scene - 1];
      if (before)
        expect(busy.path(before, YOUR_SPOTS[scene]!)).not.toHaveLength(0);
    }
  });

  it("starts the night scene out of earshot and the others within it", () => {
    for (const scene of scenes) {
      const heard = LINES.filter(
        (line) =>
          line.scene === scene &&
          inEarshot(YOUR_SPOTS[scene]!, SPOTS[line.role][scene]!),
      );
      expect(heard.length > 0).toBe(scene !== 3);
    }
  });
});

describe("tic-tac-toe on the home page", () => {
  const board = (text: string) =>
    [...text].map((mark) => (mark === "." ? "" : mark) as Mark);

  it("answers every move with one of its own", () => {
    expect(play(EMPTY, 4, () => 0)).toEqual(board("O...X...."));
  });
  it("wins before it blocks, and blocks before it guesses", () => {
    expect(outcomeOf(play(board("OO.XX...."), 8))).toBe("O");
    expect(play(board("X...O...."), 1)[2]).toBe("O");
  });
  it("ignores taken squares and finished boards", () => {
    const taken = board("X...O....");
    expect(play(taken, 0)).toBe(taken);
    const won = board("XXXOO....");
    expect(play(won, 8)).toBe(won);
  });
  it("knows a draw and lets you win", () => {
    expect(outcomeOf(board("XOXXOOOXX"))).toBe("draw");
    expect(outcomeOf(play(board("XX.OO...."), 2))).toBe("X");
  });
});
