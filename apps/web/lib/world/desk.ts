import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

export type DeskView = { id: string; x: number; y: number };

/** Desks a space may have. The server enforces it. */
export const MAX_DESKS = 10;
/** Characters a desk's document may hold. */
export const DESK_LIMIT = 20_000;
export const LANGUAGES = {
  javascript: "JavaScript",
  python: "Python",
  go: "Go",
} as const;
export type Language = keyof typeof LANGUAGES;

// Edits and cursors are sent in batches, well under the server's rate limit.
const BATCH_MS = 100;
const REMOTE = "remote";
const COLORS = ["#c94b66", "#2f7d4f", "#2b6f99", "#7a52a8", "#a85a12"];

export type DeskServerMessage =
  | { type: "desks"; payload: { desks: DeskView[] } }
  | { type: "desk-open"; payload: { id: string; updates: string[] } }
  | { type: "desk-seats"; payload: { id: string; users: string[] } }
  | { type: "desk-update"; payload: { id: string; update: string } }
  | { type: "desk-cursor"; payload: { id: string; state: string } }
  | { type: "desk-compact"; payload: { id: string; seq: number } };

export type DeskClientMessage =
  | { type: "desk"; payload: { action: "place" } }
  | { type: "desk"; payload: { action: "remove"; id: string } }
  | { type: "desk-update"; payload: { id: string; update: string } }
  | { type: "desk-cursor"; payload: { id: string; state: string } }
  | {
      type: "desk-snapshot";
      payload: { id: string; seq: number; state: string };
    };

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** The shared document of the desk you are at, kept in step over the socket. */
export class Desk {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText("code");
  private readonly meta = this.doc.getMap<string>("meta");
  readonly awareness = new Awareness(this.doc);
  private pending: Uint8Array[] = [];
  private cursorMoved = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly id: string,
    updates: string[],
    private readonly user: { userId: string; name: string },
    /** Returns false while there is no connection. */
    private readonly send: (message: DeskClientMessage) => boolean,
  ) {
    for (const update of updates) this.applyUpdate(update);
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      this.pending.push(update);
      this.schedule();
    });
    this.awareness.on("update", (_changes: unknown, origin: unknown) => {
      if (origin === REMOTE) return;
      this.cursorMoved = true;
      this.schedule();
    });
    const color = COLORS[this.doc.clientID % COLORS.length]!;
    this.awareness.setLocalStateField("user", {
      ...user,
      color,
      colorLight: `${color}33`,
    });
  }

  get language(): Language {
    const stored = this.meta.get("language");
    return stored && stored in LANGUAGES ? (stored as Language) : "javascript";
  }

  setLanguage(language: Language): void {
    this.meta.set("language", language);
  }

  onLanguage(listener: () => void): () => void {
    this.meta.observe(listener);
    return () => this.meta.unobserve(listener);
  }

  // The server cannot check what a modified client sends, so unreadable parts are
  // skipped here instead of making the desk impossible to open.
  applyUpdate(update: string): void {
    try {
      Y.applyUpdate(this.doc, fromBase64(update), REMOTE);
    } catch (error) {
      console.warn("Skipped an unreadable desk change", error);
    }
  }

  applyCursor(state: string): void {
    try {
      applyAwarenessUpdate(this.awareness, fromBase64(state), REMOTE);
    } catch (error) {
      console.warn("Skipped an unreadable desk cursor", error);
    }
  }

  /** Everything in this copy, to pass to `recover` once it has been replaced. */
  contents(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  /** Adds what an earlier copy had and the server never received, and sends it. */
  recover(contents: Uint8Array): void {
    Y.applyUpdate(this.doc, contents);
  }

  /** Drops the cursors of people who left and shows ours to people who arrived. */
  seated(users: string[]): void {
    const gone = [...this.awareness.getStates()]
      .filter(
        ([client, state]) =>
          client !== this.doc.clientID &&
          !users.includes((state.user as { userId?: string })?.userId ?? ""),
      )
      .map(([client]) => client);
    removeAwarenessStates(this.awareness, gone, REMOTE);
    if (users.some((id) => id !== this.user.userId)) {
      this.cursorMoved = true;
      this.schedule();
    }
  }

  /** Answers the server's request to merge its log of updates. */
  compact(seq: number): void {
    const state = toBase64(Y.encodeStateAsUpdate(this.doc));
    this.send({
      type: "desk-snapshot",
      payload: { id: this.id, seq, state },
    });
  }

  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pending.length) {
      const update = toBase64(Y.mergeUpdates(this.pending));
      const payload = { id: this.id, update };
      if (this.send({ type: "desk-update", payload })) this.pending = [];
    }
    if (this.cursorMoved && this.awareness.getLocalState()) {
      this.cursorMoved = false;
      const state = toBase64(
        encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
      );
      this.send({ type: "desk-cursor", payload: { id: this.id, state } });
    }
  }

  close(): void {
    clearTimeout(this.timer);
    this.pending = [];
    this.cursorMoved = false;
    this.awareness.destroy();
    this.doc.destroy();
  }

  private schedule(): void {
    this.timer ??= setTimeout(() => this.flush(), BATCH_MS);
  }
}
