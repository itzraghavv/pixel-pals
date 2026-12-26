import type { DeskClientMessage, DeskServerMessage } from "./desk";
import type { Emote } from "./emotes";
import type { FocusAction, FocusState } from "./focus";
import type { GameAction, GamesState } from "./games";
import type { Direction, Point } from "./grid";

export type Presence = Point & {
  userId: string;
  username: string;
  avatarUrl: string;
  dir?: Direction;
  pal?: PalView;
};
export type PalSpecies = "ember" | "pebble" | "sprout";
export type PalMood = "happy" | "content" | "sleepy";
export type PalView = {
  species: PalSpecies;
  name: string;
  level: number;
  mood: PalMood;
};
export type PalCare = "pet" | "feed";
export type Channel = "space" | "nearby" | "direct";
export type ChatMessage = {
  id: string;
  channel: Channel;
  userId: string;
  username: string;
  text: string;
  ts: string;
  to?: string;
};

export type ServerMessage =
  | DeskServerMessage
  | { type: "space-joined"; payload: { self: Presence; users: Presence[] } }
  | { type: "user-joined"; payload: Presence }
  | { type: "movement"; payload: Point & { userId: string; dir: Direction } }
  | { type: "movement-rejected"; payload: Point }
  | { type: "user-left"; payload: { userId: string } }
  | { type: "proximity"; payload: { groupId: string; peers: string[] } }
  | { type: "chat"; payload: ChatMessage }
  | { type: "space-updated"; payload: Record<string, never> }
  | { type: "games"; payload: GamesState }
  | { type: "focus"; payload: FocusState }
  | { type: "recording"; payload: { enabled: boolean } }
  | { type: "pal"; payload: { userId: string; pal: PalView } }
  | {
      type: "pal-reaction";
      payload: { userId: string; byUserId: string; action: PalCare };
    }
  | { type: "emote"; payload: { userId: string; emoji: Emote } }
  | { type: "error"; payload: { code: string | number; message: string } }
  | { type: "pong"; payload: { t: number } };

export type ClientMessage =
  | DeskClientMessage
  | { type: "move"; payload: Point }
  | { type: "chat"; payload: { text: string; channel: Channel; to?: string } }
  | { type: "focus"; payload: FocusAction }
  | { type: "game"; payload: GameAction }
  | { type: "pal"; payload: { action: PalCare; userId: string } }
  | { type: "emote"; payload: { emoji: Emote } }
  | { type: "ping"; payload: { t: number } };

export type ConnectionStatus =
  "connecting" | "connected" | "reconnecting" | "offline" | "closed";
/** Reasons the client must not reconnect by itself. */
export type EndReason = "no-access" | "not-found" | "replaced";

const ENDINGS: Record<number, EndReason> = {
  4003: "no-access",
  4004: "not-found",
  4009: "replaced",
};
const PING_MS = 10_000;
const PONG_MS = 15_000;
const MAX_DELAY_MS = 10_000;

export function retryDelay(attempt: number, random = Math.random()): number {
  return Math.round(
    Math.min(MAX_DELAY_MS, 250 * 2 ** attempt) * (0.5 + random / 2),
  );
}

type Options = {
  url: string;
  spaceId: string;
  getToken: (renew?: boolean) => Promise<string | null>;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus, reason?: EndReason) => void;
};

/** Keeps one space joined: reconnects with backoff and rejoins with a fresh token. */
export class RealtimeClient {
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private attempt = 0;
  /** When the oldest ping without any answer was sent, or 0. */
  private pingedAt = 0;
  /** Access was refused, perhaps only because the token is old. */
  private refused = false;
  private joined = false;
  private stopped = true;
  /** Invalidates callbacks and pending work from earlier connections. */
  private generation = 0;

  constructor(private readonly options: Options) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.refused = false;
    this.attempt = 0;
    window.addEventListener("online", this.goOnline);
    window.addEventListener("offline", this.goOffline);
    this.options.onStatus("connecting");
    if (navigator.onLine) void this.connect();
    else this.goOffline();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener("online", this.goOnline);
    window.removeEventListener("offline", this.goOffline);
    this.disconnect();
  }

  send(message: ClientMessage): boolean {
    if (!this.joined || this.socket?.readyState !== WebSocket.OPEN)
      return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private readonly goOnline = () => {
    if (this.joined) return;
    this.attempt = 0;
    this.disconnect();
    this.options.onStatus("reconnecting");
    void this.connect();
  };

  private readonly goOffline = () => {
    this.disconnect();
    this.options.onStatus("offline");
  };

  private disconnect(): void {
    this.generation++;
    this.joined = false;
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    this.socket?.close();
    this.socket = null;
  }

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    let token: string | null;
    try {
      token = await this.options.getToken(this.refused);
    } catch {
      if (generation === this.generation) this.reconnect();
      return;
    }
    if (generation !== this.generation) return;
    if (!token) return this.end("no-access");

    const { url, spaceId } = this.options;
    const socket = new WebSocket(
      `${url}?spaceId=${encodeURIComponent(spaceId)}`,
    );
    this.socket = socket;
    this.pingedAt = 0;
    this.heartbeat = setInterval(() => {
      // A dropped network can leave a socket open without any error. Browsers slow this
      // timer down in background tabs, so only an unanswered ping counts, not silence.
      const now = Date.now();
      if (this.pingedAt && now - this.pingedAt > PONG_MS)
        return this.reconnect();
      this.pingedAt ||= now;
      this.send({ type: "ping", payload: { t: now } });
    }, PING_MS);
    socket.onopen = () =>
      socket.send(
        JSON.stringify({ type: "join", payload: { spaceId, token } }),
      );
    socket.onmessage = (event: MessageEvent<string>) => {
      if (generation !== this.generation) return;
      this.pingedAt = 0;
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === "space-joined") {
        this.joined = true;
        this.refused = false;
        this.attempt = 0;
        this.options.onMessage(message);
        this.options.onStatus("connected");
      } else {
        this.options.onMessage(message);
      }
    };
    socket.onclose = (event) => {
      if (generation !== this.generation) return;
      const ending = ENDINGS[event.code];
      if (ending === "no-access" && !this.refused) {
        // On a slow clock an expired token looks valid here. Try once with a new one.
        this.refused = true;
        this.reconnect();
      } else if (ending) this.end(ending);
      else this.reconnect();
    };
  }

  private reconnect(): void {
    this.disconnect();
    if (this.stopped) return;
    this.options.onStatus("reconnecting");
    this.retry = setTimeout(
      () => void this.connect(),
      retryDelay(this.attempt++),
    );
  }

  private end(reason: EndReason): void {
    this.stop();
    this.options.onStatus("closed", reason);
  }
}
