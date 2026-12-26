import type { components } from "../api/schema";
import type { Direction } from "./grid";

export type ReplayEvent = components["schemas"]["ReplayEvent"];
export type Ghost = {
  userId: string;
  username: string;
  avatarUrl: string;
  x: number;
  y: number;
  dir: Direction;
};
export type Line = {
  id: string;
  t: number;
  userId: string;
  username: string;
  text: string;
};
export type Frame = { people: Ghost[]; chat: Line[] };

/** An occupied room records a snapshot every minute, so a longer silence means empty. */
export const QUIET_MS = 150_000;
const CHAT_LINES = 50;

const ghost = (user: components["schemas"]["ReplayUser"]): Ghost => ({
  userId: user.userId,
  username: user.username ?? "",
  avatarUrl: user.avatarUrl ?? "",
  x: user.x,
  y: user.y,
  dir: (user.dir as Direction) || "down",
});

/** Replays events up to time t. The same events and time always give the same frame. */
export function frameAt(events: ReplayEvent[], t: number): Frame {
  const people = new Map<string, Ghost>();
  const chat: Line[] = [];
  let last = 0;
  for (const event of events) {
    if (event.t > t) break;
    if (event.t - last > QUIET_MS) people.clear();
    last = event.t;
    const user = event.user;
    if (event.type === "snapshot") {
      people.clear();
      for (const each of event.users ?? [])
        people.set(each.userId, ghost(each));
    } else if (!user) {
      continue;
    } else if (event.type === "join") {
      people.set(user.userId, ghost(user));
    } else if (event.type === "leave") {
      people.delete(user.userId);
    } else if (event.type === "move") {
      // Unknown until a snapshot names them, if their join was trimmed away.
      const known = people.get(user.userId);
      if (known)
        people.set(user.userId, {
          ...known,
          x: user.x,
          y: user.y,
          dir: (user.dir as Direction) || known.dir,
        });
    } else {
      chat.push({
        id: event.id,
        t: event.t,
        userId: user.userId,
        username: user.username ?? "",
        text: event.text ?? "",
      });
    }
  }
  if (t - last > QUIET_MS) people.clear();
  return { people: [...people.values()], chat: chat.slice(-CHAT_LINES) };
}

const placeOf = ({ x, y, dir }: components["schemas"]["ReplayUser"]) =>
  `${x},${y},${dir || "down"}`;
const describe = (positions: Map<string, string>) =>
  JSON.stringify([...positions].sort(([a], [b]) => (a < b ? -1 : 1)));

/** The stretches of time worth playing, so that empty hours can be skipped. */
export type Span = { start: number; end: number };

export function spansOf(events: ReplayEvent[]): Span[] {
  const spans: Span[] = [];
  let present: string | null = null;
  const positions = new Map<string, string>();
  for (const { type, t, user, users } of events) {
    if (type === "snapshot") {
      // Someone who leaves a tab open is recorded every minute without anything happening.
      positions.clear();
      for (const each of users ?? []) positions.set(each.userId, placeOf(each));
      if (describe(positions) === present) continue;
    } else if (user && type === "leave") {
      positions.delete(user.userId);
    } else if (user && type !== "chat") {
      positions.set(user.userId, placeOf(user));
    }
    present = describe(positions);
    const span = spans.at(-1);
    if (span && t - span.end <= QUIET_MS) span.end = t;
    else spans.push({ start: t, end: t });
  }
  return spans;
}

export const lengthOf = (spans: Span[]) =>
  spans.reduce((sum, span) => sum + span.end - span.start, 0);

/** Turns a position on the gapless timeline back into a clock time. */
export function timeAt(spans: Span[], position: number): number {
  let left = Math.max(0, position);
  for (const span of spans) {
    const size = span.end - span.start;
    if (left <= size) return span.start + left;
    left -= size;
  }
  return spans.at(-1)?.end ?? 0;
}
