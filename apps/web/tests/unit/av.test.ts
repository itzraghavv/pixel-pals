import { describe, expect, it } from "vitest";
import { audience, signalUrl, volumeAt } from "../../lib/av/rules";

describe("nearby call rules", () => {
  it("shares only with the current group", () => {
    const state = { selfId: "me", nearby: ["bob", "me", "ada"] };
    expect(audience({ ...state, status: "connected" })).toEqual(["ada", "bob"]);
  });

  it("shares with nobody while the group could be out of date", () => {
    for (const status of ["reconnecting", "offline", "closed"] as const) {
      expect(audience({ status, selfId: "me", nearby: ["ada"] })).toEqual([]);
    }
  });

  it("gets quieter with distance but stays audible", () => {
    const at = (x: number) => volumeAt({ x: 0, y: 0 }, { x, y: 0 });
    expect([0, 1, 2, 3, 9].map(at)).toEqual([1, 1, 0.75, 0.5, 0.25]);
  });

  it("resolves a path against the web origin", () => {
    expect(signalUrl("/livekit", "https://pals.example")).toBe(
      "wss://pals.example/livekit",
    );
    expect(signalUrl("ws://localhost:7880", "http://localhost:3000")).toBe(
      "ws://localhost:7880",
    );
  });
});
