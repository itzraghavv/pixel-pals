import { describe, expect, it } from "vitest";
import {
  frameAt,
  lengthOf,
  spansOf,
  timeAt,
  type ReplayEvent,
} from "../../lib/world/replay";

const ada = { userId: "ada", username: "ada", x: 0, y: 0 };
const events: ReplayEvent[] = [
  { id: "1", type: "move", t: 500, user: { userId: "eve", x: 1, y: 1 } },
  { id: "2", type: "join", t: 1_000, user: ada },
  {
    id: "3",
    type: "move",
    t: 2_000,
    user: { userId: "ada", x: 1, y: 0, dir: "right" },
  },
  { id: "4", type: "chat", t: 3_000, user: ada, text: "hi" },
  { id: "5", type: "snapshot", t: 1_000_000, users: [{ ...ada, x: 3 }] },
  { id: "6", type: "leave", t: 1_001_000, user: ada },
];

describe("replay", () => {
  it("rebuilds any moment", () => {
    expect(frameAt(events, 999).people).toEqual([]);
    expect(frameAt(events, 1_500).people[0]).toMatchObject({ x: 0 });
    expect(frameAt(events, 3_000).people[0]).toMatchObject({
      x: 1,
      dir: "right",
    });
    expect(frameAt(events, 3_000).chat.map((line) => line.text)).toEqual([
      "hi",
    ]);
    // Someone may be called Host, so the page needs the ID to mark the AI's messages.
    expect(frameAt(events, 3_000).chat[0]?.userId).toBe("ada");
    expect(frameAt(events, 1_000_000).people[0]).toMatchObject({ x: 3 });
    expect(frameAt(events, 1_001_000).people).toEqual([]);
  });

  it("treats a long silence as an empty room and skips it", () => {
    expect(frameAt(events, 500_000).people).toEqual([]);
    const spans = spansOf(events);
    expect(spans).toEqual([
      { start: 500, end: 3_000 },
      { start: 1_000_000, end: 1_001_000 },
    ]);
    expect(lengthOf(spans)).toBe(3_500);
    expect(timeAt(spans, 2_500)).toBe(3_000);
    expect(timeAt(spans, 2_600)).toBe(1_000_100);
  });

  it("skips hours in which someone only left a tab open", () => {
    const idle: ReplayEvent[] = [{ id: "0", type: "join", t: 0, user: ada }];
    for (let minute = 1; minute <= 600; minute++)
      idle.push({
        id: `${minute}`,
        type: "snapshot",
        t: minute * 60_000,
        users: [ada],
      });
    idle.push({
      id: "x",
      type: "move",
      t: 36_010_000,
      user: { ...ada, x: 1 },
    });
    expect(lengthOf(spansOf(idle))).toBe(0);
    expect(frameAt(idle, 18_000_000).people).toHaveLength(1);
  });
});
