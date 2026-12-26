import { describe, expect, it } from "vitest";
import { clock, duration, focusTimer, phaseAt } from "../../lib/world/focus";

const state = {
  running: true,
  startedAt: "2026-01-05T09:00:00Z",
  focusSeconds: 60,
  breakSeconds: 30,
  participants: ["ada"],
  serverTime: "2026-01-05T09:00:10Z",
};

describe("focus timer", () => {
  it("follows the server clock even when this one is wrong", () => {
    const received = 5_000_000;
    const timer = focusTimer(state, received)!;
    expect(phaseAt(timer, received)).toEqual({
      name: "focus",
      remainingMs: 50_000,
    });
    expect(phaseAt(timer, received + 50_000)).toEqual({
      name: "break",
      remainingMs: 30_000,
    });
    expect(phaseAt(timer, received + 80_000).name).toBe("focus");
  });

  it("is empty when stopped", () => {
    expect(
      focusTimer({ ...state, running: false, participants: [] }, 0),
    ).toBeNull();
  });

  it("formats times", () => {
    expect(clock(59_001)).toBe("1:00");
    expect(duration(45)).toBe("45 s");
    expect(duration(3 * 3600 + 5 * 60)).toBe("3 h 5 min");
  });
});
