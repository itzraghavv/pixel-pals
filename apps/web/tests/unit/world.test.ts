import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Space } from "../../lib/api/client";
import { retryDelay, type ChatMessage } from "../../lib/world/realtime";
import { mergeMessages, STEP_MS, WorldSession } from "../../lib/world/session";

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  sent: { type: string; payload: Record<string, unknown> }[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number }) => void;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  receive(type: string, payload: unknown) {
    this.onmessage?.({ data: JSON.stringify({ type, payload }) });
  }
  get moves() {
    return this.sent
      .filter((m) => m.type === "move")
      .map((m) => [m.payload.x, m.payload.y]);
  }
}

const element = {
  id: "wall",
  width: 1,
  height: 1,
  static: true,
  imageUrl: "/w.png",
};
const space: Space = {
  id: "s",
  name: "S",
  dimensions: "6x3",
  role: "owner",
  replayEnabled: false,
  callsEnabled: false,
  layoutVersion: "v1",
  areas: [],
  elements: [{ id: "p", x: 3, y: 0, element }],
};
const person = (userId: string, x: number, y: number) => ({
  userId,
  username: userId,
  avatarUrl: "",
  x,
  y,
});
const chat = (id: string, userId = "other"): ChatMessage => ({
  id,
  userId,
  username: userId,
  text: id,
  channel: "space",
  ts: "2026-01-01T00:00:00Z",
});

let target: EventTarget;
let session: WorldSession;
const getToken = vi.fn(async (_renew?: boolean) => "token");
const onLayoutChanged = vi.fn();
const flush = () => vi.advanceTimersByTimeAsync(0);
const socket = () => FakeSocket.all.at(-1)!;
const state = () => session.store.getState();
const position = () => [state().players.me!.x, state().players.me!.y];

async function join() {
  await flush();
  socket().onopen?.();
  socket().receive("space-joined", {
    self: person("me", 0, 0),
    users: [person("other", 5, 2)],
  });
  await flush();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(1);
  FakeSocket.all = [];
  target = new EventTarget();
  vi.stubGlobal("window", target);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("WebSocket", FakeSocket);
  session = new WorldSession({
    url: "ws://x/ws",
    space,
    getToken,
    onLayoutChanged,
    loadHistory: async () => [],
  });
  session.start();
  await join();
});
afterEach(() => {
  session.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  getToken.mockClear();
  onLayoutChanged.mockClear();
});

test("joins with the routing spaceId and a token", () => {
  expect(socket().url).toBe("ws://x/ws?spaceId=s");
  expect(socket().sent[0]).toEqual({
    type: "join",
    payload: { spaceId: "s", token: "token" },
  });
  expect(state().status).toBe("connected");
});

test("predicts moves, repeats while held and stops at walls without asking the server", async () => {
  session.press("right");
  expect(position()).toEqual([1, 0]);
  await vi.advanceTimersByTimeAsync(STEP_MS * 5);
  expect(position()).toEqual([2, 0]);
  expect(socket().moves).toEqual([
    [1, 0],
    [2, 0],
  ]);
  session.release("right");
});

test("quick taps are not lost and cannot exceed the walking speed", async () => {
  session.press("down");
  session.release("down");
  session.press("right");
  session.release("right");
  expect(socket().moves).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(STEP_MS * 3);
  expect(socket().moves).toEqual([
    [0, 1],
    [1, 1],
  ]);
});

test("a rejection snaps back and cancels the walk", async () => {
  const snaps: boolean[] = [];
  session.events.on("moved", ({ snap }) => snaps.push(snap));
  session.walkTo({ x: 2, y: 2 });
  socket().receive("movement-rejected", { x: 0, y: 0 });
  expect(position()).toEqual([0, 0]);
  await vi.advanceTimersByTimeAsync(STEP_MS * 5);
  expect(position()).toEqual([0, 0]);
  expect(snaps).toEqual([false, true]);
});

test("walks to a tile around the wall", async () => {
  session.walkTo({ x: 4, y: 0 });
  await vi.advanceTimersByTimeAsync(STEP_MS * 10);
  expect(position()).toEqual([4, 0]);
});

test("reconnects with backoff, rejoins and ignores input meanwhile", async () => {
  socket().onclose?.({ code: 1012 });
  expect(state().status).toBe("reconnecting");
  session.press("right");
  expect(position()).toEqual([0, 0]);
  await vi.advanceTimersByTimeAsync(250);
  expect(FakeSocket.all).toHaveLength(2);
  await join();
  expect(state().status).toBe("connected");
  expect(getToken).toHaveBeenCalledTimes(2);
});

test("goes offline and resumes when the network returns", async () => {
  target.dispatchEvent(new Event("offline"));
  expect(state().status).toBe("offline");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(FakeSocket.all).toHaveLength(1);
  target.dispatchEvent(new Event("online"));
  await join();
  expect(state().status).toBe("connected");
});

test("a silent connection is replaced", async () => {
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state().status).toBe("reconnecting");
});

test("a slow background timer does not end a connection that answers", async () => {
  const now = Date.now();
  vi.setSystemTime(now + 60_000); // The next tick comes a minute late.
  await vi.advanceTimersByTimeAsync(10_000);
  socket().receive("pong", { t: 0 });
  vi.setSystemTime(now + 130_000);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(state().status).toBe("connected");
  expect(FakeSocket.all).toHaveLength(1);
});

test("refused access is tried once more with a new token", async () => {
  socket().onclose?.({ code: 4003 });
  expect(state().status).toBe("reconnecting");
  await vi.advanceTimersByTimeAsync(250);
  expect(getToken).toHaveBeenLastCalledWith(true);
  expect(FakeSocket.all).toHaveLength(2);
  socket().onclose?.({ code: 4003 });
  expect(state()).toMatchObject({ status: "closed", endReason: "no-access" });
});

test("rejoining reloads the layout and forgets input from before", async () => {
  expect(onLayoutChanged).not.toHaveBeenCalled();
  socket().onclose?.({ code: 1012 });
  session.walkTo({ x: 2, y: 2 });
  await vi.advanceTimersByTimeAsync(250);
  await join();
  await vi.advanceTimersByTimeAsync(STEP_MS * 5);
  expect(position()).toEqual([0, 0]);
  expect(onLayoutChanged).toHaveBeenCalledOnce();
});

test("being replaced by another tab does not reconnect", async () => {
  socket().onclose?.({ code: 4009 });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state()).toMatchObject({ status: "closed", endReason: "replaced" });
  expect(FakeSocket.all).toHaveLength(1);
});

test("tracks other people, layout changes and unread chat", () => {
  socket().receive("movement", { userId: "other", x: 4, y: 2, dir: "left" });
  expect(state().players.other).toMatchObject({ x: 4, dir: "left" });
  socket().receive("space-updated", {});
  expect(onLayoutChanged).toHaveBeenCalledOnce();
  socket().receive("chat", chat("1"));
  socket().receive("chat", chat("2", "me"));
  expect(state().unread).toBe(1);
  session.setChatVisible(true);
  expect(state().unread).toBe(0);
  socket().receive("user-left", { userId: "other" });
  expect(state().players.other).toBeUndefined();
});

test("the AI host's greeting is kept once across reconnects", () => {
  socket().receive("chat", chat("1-welcome", "ai-host"));
  socket().receive("chat", chat("2", "ai-host"));
  socket().receive("chat", chat("3-welcome", "ai-host"));
  expect(state().messages.map((m) => m.id)).toEqual(["1-welcome", "2"]);
  expect(state().unread).toBe(2);
});

test("a reaction shows for three seconds, counted from the newest one", async () => {
  socket().receive("emote", { userId: "other", emoji: "👋" });
  await vi.advanceTimersByTimeAsync(2_000);
  socket().receive("emote", { userId: "other", emoji: "🎉" });
  await vi.advanceTimersByTimeAsync(2_999);
  expect(state().emotes.other?.emoji).toBe("🎉");
  await vi.advanceTimersByTimeAsync(1);
  expect(state().emotes.other).toBeUndefined();
});

test("history and live messages merge by id in order", () => {
  expect(
    mergeMessages([chat("2"), chat("3")], [chat("1"), chat("2")]).map(
      (m) => m.id,
    ),
  ).toEqual(["1", "2", "3"]);
});

test("retry delays grow to a limit", () => {
  expect([0, 1, 2, 20].map((n) => retryDelay(n, 1))).toEqual([
    250, 500, 1000, 10_000,
  ]);
  expect(retryDelay(0, 0)).toBe(125);
});
