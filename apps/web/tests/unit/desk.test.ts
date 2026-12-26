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
  const desk = new Desk("d1", updates, { userId: name, name }, (message) =>
    sent.push(message),
  );
  return { desk, sent };
};

const updatesIn = (sent: DeskClientMessage[]) =>
  sent.flatMap((m) => (m.type === "desk-update" ? [m.payload.update] : []));

describe("Desk", () => {
  afterEach(() => vi.useRealTimers());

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
});
