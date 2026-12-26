import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  Desk,
  fromBase64,
  toBase64,
  type DeskClientMessage,
} from "../../lib/world/desk";

const open = (name: string, updates: string[] = []) => {
  const sent: DeskClientMessage[] = [];
  const line = { up: true };
  const desk = new Desk("d1", updates, { userId: name, name }, (message) => {
    if (line.up) sent.push(message);
    return line.up;
  });
  return { desk, sent, line };
};

const updatesIn = (sent: DeskClientMessage[]) =>
  sent.flatMap((m) => (m.type === "desk-update" ? [m.payload.update] : []));

describe("Desk", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("round-trips bytes", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it("batches edits and converges when two people type at once", () => {
    vi.useFakeTimers();
    const ada = open("ada");
    const bob = open("bob");
    ada.desk.text.insert(0, "const a = 1;");
    ada.desk.text.insert(0, "// ada\n");
    bob.desk.text.insert(0, "// bob\n");
    vi.advanceTimersByTime(100);
    expect(updatesIn(ada.sent)).toHaveLength(1);
    for (const update of updatesIn(ada.sent)) bob.desk.applyUpdate(update);
    for (const update of updatesIn(bob.sent)) ada.desk.applyUpdate(update);
    expect(ada.desk.text.toString()).toBe(bob.desk.text.toString());
    expect(ada.desk.text.toString()).toContain("// bob");
  });

  it("does not echo what it receives, and rebuilds from the log", () => {
    vi.useFakeTimers();
    const source = new Y.Doc();
    source.getText("code").insert(0, "hello");
    const { desk, sent } = open("ada", [
      toBase64(Y.encodeStateAsUpdate(source)),
    ]);
    vi.advanceTimersByTime(100);
    expect(desk.text.toString()).toBe("hello");
    expect(updatesIn(sent)).toHaveLength(0);

    desk.compact(3);
    const snapshot = sent.find((m) => m.type === "desk-snapshot");
    expect(snapshot?.payload).toMatchObject({ id: "d1", seq: 3 });
  });

  it("skips changes it cannot read and still opens", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const source = new Y.Doc();
    source.getText("code").insert(0, "hello");
    const bad = toBase64(Uint8Array.of(255));
    const good = toBase64(Y.encodeStateAsUpdate(source));
    const { desk } = open("ada", [bad, good, bad]);
    desk.applyUpdate(bad);
    desk.applyCursor(bad);
    expect(desk.text.toString()).toBe("hello");
  });

  it("keeps changes that could not be sent", () => {
    vi.useFakeTimers();
    const ada = open("ada");
    ada.line.up = false;
    ada.desk.text.insert(0, "one ");
    vi.advanceTimersByTime(100);
    ada.line.up = true;
    ada.desk.text.insert(4, "two");
    vi.advanceTimersByTime(100);
    expect(open("bob", updatesIn(ada.sent)).desk.text.toString()).toBe(
      "one two",
    );
  });

  it("sends what the server missed after reconnecting, and nothing else", () => {
    vi.useFakeTimers();
    const before = open("ada");
    before.desk.text.insert(0, "sent ");
    vi.advanceTimersByTime(100);
    const known = updatesIn(before.sent);
    const same = open("ada", known);
    same.desk.recover(before.desk.contents());
    vi.advanceTimersByTime(100);
    expect(updatesIn(same.sent)).toHaveLength(0);

    before.desk.text.insert(5, "lost");
    const after = open("ada", known);
    after.desk.recover(before.desk.contents());
    vi.advanceTimersByTime(100);
    expect(updatesIn(after.sent)).toHaveLength(1);
    expect(
      open("bob", [...known, ...updatesIn(after.sent)]).desk.text.toString(),
    ).toBe("sent lost");
  });
});
