import { createStore } from "zustand/vanilla";
import type { ChatHistoryMessage, Space } from "../api/client";
import { Emitter } from "../emitter";
import { Desk, type DeskServerMessage, type DeskView } from "./desk";
import { EMOTE_MS, type Emote } from "./emotes";
import { focusTimer, type FocusAction, type FocusTimer } from "./focus";
import { gamesFrom, type GameAction, type Games } from "./games";
import {
  Grid,
  parseDimensions,
  STEPS,
  type Direction,
  type Point,
} from "./grid";
import {
  RealtimeClient,
  type Channel,
  type ChatMessage,
  type ConnectionStatus,
  type EndReason,
  type PalCare,
  type Presence,
  type ServerMessage,
} from "./realtime";

/** About six tiles per second, well under the server's limit of 20. */
export const STEP_MS = 160;
/** How close you must stand to look after someone else's pal. */
export const CARE_REACH = 2;
/** Matches the server's default PROXIMITY_RADIUS; used only to draw the ring. */
export const NEARBY_RADIUS = 3;

export type Player = Presence & { dir: Direction };
export type RoomState = {
  status: ConnectionStatus;
  endReason: EndReason | null;
  selfId: string | null;
  players: Record<string, Player>;
  nearby: string[];
  messages: ChatMessage[];
  unread: number;
  chatVisible: boolean;
  notice: string | null;
  focus: FocusTimer | null;
  games: Games | null;
  gameNotice: string | null;
  recording: boolean;
  desks: DeskView[];
  /** The desk you are standing at, with its shared document. */
  desk: { id: string; users: string[]; doc: Desk } | null;
  /** Reactions still showing. A repeat is a new object, so it can be shown again. */
  emotes: Record<string, { emoji: Emote }>;
};

export type WorldEvents = {
  /** Everyone was replaced, after joining or rejoining. */
  reset: void;
  joined: Player;
  moved: { player: Player; snap: boolean };
  left: string;
  layout: Space;
  "focus-user": string;
  "pal-changed": Player;
  cared: { userId: string; action: PalCare };
};

type Options = {
  url: string;
  space: Space;
  getToken: (renew?: boolean) => Promise<string | null>;
  loadHistory: () => Promise<ChatHistoryMessage[]>;
  onLayoutChanged: () => void;
};

/** One visit to a space: connection, prediction and room state, without any rendering. */
export class WorldSession {
  readonly events = new Emitter<WorldEvents>();
  readonly store = createStore<RoomState>(() => ({
    status: "connecting",
    endReason: null,
    selfId: null,
    players: {},
    nearby: [],
    messages: [],
    unread: 0,
    chatVisible: false,
    notice: null,
    focus: null,
    games: null,
    gameNotice: null,
    recording: false,
    desks: [],
    desk: null,
    emotes: {},
  }));
  space: Space;

  private grid: Grid;
  private readonly client: RealtimeClient;
  private readonly held: Direction[] = [];
  private tapped: Direction | null = null;
  private walk: Direction[] = [];
  private readonly emoteTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The desk open when the connection dropped, which may hold unsent changes. */
  private lostDesk: { id: string; contents: Uint8Array } | null = null;

  constructor(private readonly options: Options) {
    this.space = options.space;
    this.grid = gridOf(options.space);
    this.client = new RealtimeClient({
      url: options.url,
      spaceId: options.space.id,
      getToken: options.getToken,
      onMessage: (message) => this.receive(message),
      onStatus: (status, reason) => {
        if (status !== "connected") this.halt();
        this.store.setState({ status, endReason: reason ?? null });
      },
    });
  }

  start = () => this.client.start();

  stop(): void {
    this.halt();
    this.closeDesk();
    this.clearEmotes();
    this.client.stop();
  }

  setSpace(space: Space): void {
    if (space === this.space) return;
    this.space = space;
    this.grid = gridOf(space);
    this.walk = [];
    this.events.emit("layout", space);
  }

  press(direction: Direction): void {
    if (!this.connected()) return;
    this.walk = [];
    if (!this.held.includes(direction)) this.held.push(direction);
    this.tapped = direction;
    if (!this.timer) this.tick();
  }

  release(direction: Direction): void {
    const index = this.held.indexOf(direction);
    if (index >= 0) this.held.splice(index, 1);
  }

  /** Forget held keys, for example when the window loses focus. */
  halt(): void {
    this.held.length = 0;
    this.tapped = null;
    this.walk = [];
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  walkTo(target: Point): void {
    const self = this.self();
    if (!self || !this.connected()) return;
    this.walk = this.grid.path(self, target);
    if (!this.timer) this.tick();
  }

  say(text: string, channel: Channel, to?: string): boolean {
    this.store.setState({ notice: null });
    return this.client.send({ type: "chat", payload: { text, channel, to } });
  }

  focusOn(action: FocusAction): boolean {
    return this.client.send({ type: "focus", payload: action });
  }

  placeDesk(): boolean {
    return this.client.send({ type: "desk", payload: { action: "place" } });
  }

  removeDesk(id: string): boolean {
    return this.client.send({
      type: "desk",
      payload: { action: "remove", id },
    });
  }

  play(action: GameAction): boolean {
    this.store.setState({ gameNotice: null });
    return this.client.send({ type: "game", payload: action });
  }

  emote(emoji: Emote): boolean {
    return this.client.send({ type: "emote", payload: { emoji } });
  }

  care(userId: string, action: PalCare): boolean {
    return this.client.send({ type: "pal", payload: { userId, action } });
  }

  setChatVisible(chatVisible: boolean): void {
    this.store.setState((state) => ({
      chatVisible,
      unread: chatVisible ? 0 : state.unread,
    }));
  }

  locate = (userId: string) => this.events.emit("focus-user", userId);

  private connected = () => this.store.getState().status === "connected";

  private self(): Player | undefined {
    const { players, selfId } = this.store.getState();
    return selfId ? players[selfId] : undefined;
  }

  private tick(): void {
    const direction = this.tapped ?? this.held.at(-1) ?? this.walk.shift();
    this.tapped = null;
    if (!direction) {
      this.timer = undefined;
      return;
    }
    this.step(direction);
    this.timer = setTimeout(() => this.tick(), STEP_MS);
  }

  /** Moves locally at once. The server only answers when it disagrees. */
  private step(dir: Direction): void {
    const self = this.self();
    if (!self || !this.connected()) return;
    const target = { x: self.x + STEPS[dir].x, y: self.y + STEPS[dir].y };
    const free = this.grid.free(target);
    if (!free) this.walk = [];
    if (free && !this.client.send({ type: "move", payload: target })) return;
    this.place({ ...self, ...(free ? target : {}), dir }, false);
  }

  private place(player: Player, snap: boolean): void {
    this.store.setState((state) => ({
      players: { ...state.players, [player.userId]: player },
    }));
    this.events.emit("moved", { player, snap });
  }

  private receive(message: ServerMessage): void {
    const state = this.store.getState();
    switch (message.type) {
      case "space-joined": {
        const { self, users } = message.payload;
        this.halt();
        // The layout may have changed while this tab was away.
        if (state.selfId) this.options.onLayoutChanged();
        const players: Record<string, Player> = {};
        for (const user of [self, ...users])
          players[user.userId] = facing(user);
        this.store.setState({
          selfId: self.userId,
          players,
          nearby: [],
          notice: null,
          // A running timer and any games are sent right after this.
          focus: null,
          games: null,
          gameNotice: null,
          recording: false,
          // Desks, if the space has any, are sent right after this too.
          desks: [],
        });
        if (state.desk) {
          const { id, doc } = state.desk;
          this.lostDesk = { id, contents: doc.contents() };
        }
        this.closeDesk();
        this.clearEmotes();
        this.events.emit("reset", undefined);
        void this.loadHistory();
        break;
      }
      case "user-joined": {
        const player = facing(message.payload);
        this.store.setState({
          players: { ...state.players, [player.userId]: player },
        });
        this.events.emit("joined", player);
        break;
      }
      case "movement": {
        const { userId, x, y, dir } = message.payload;
        const player = state.players[userId];
        if (player)
          this.place({ ...player, x, y, dir: dir || player.dir }, false);
        break;
      }
      case "movement-rejected": {
        const self = this.self();
        this.walk = [];
        if (self) this.place({ ...self, ...message.payload }, true);
        break;
      }
      case "user-left": {
        const players = { ...state.players };
        delete players[message.payload.userId];
        this.store.setState({ players });
        this.dropEmote(message.payload.userId);
        this.events.emit("left", message.payload.userId);
        break;
      }
      case "proximity":
        this.store.setState({ nearby: message.payload.peers });
        break;
      case "chat":
        // The AI host greets again after a reconnect. Keep the first greeting.
        if (isWelcome(message.payload) && state.messages.some(isWelcome)) break;
        this.addMessages([message.payload]);
        if (!state.chatVisible && message.payload.userId !== state.selfId) {
          this.store.setState({ unread: state.unread + 1 });
        }
        break;
      case "emote":
        this.showEmote(message.payload.userId, message.payload.emoji);
        break;
      case "recording":
        this.store.setState({ recording: message.payload.enabled });
        break;
      case "games":
        this.store.setState({
          games: gamesFrom(message.payload, Date.now()),
        });
        break;
      case "focus":
        this.store.setState({
          focus: focusTimer(message.payload, Date.now()),
        });
        break;
      case "pal": {
        const player = state.players[message.payload.userId];
        if (!player) break;
        const changed = { ...player, pal: message.payload.pal };
        this.store.setState({
          players: { ...state.players, [changed.userId]: changed },
        });
        this.events.emit("pal-changed", changed);
        break;
      }
      case "pal-reaction":
        this.events.emit("cared", message.payload);
        break;
      case "desks":
      case "desk-open":
      case "desk-seats":
      case "desk-update":
      case "desk-cursor":
      case "desk-compact":
        this.receiveDesk(message);
        break;
      case "space-updated":
        this.options.onLayoutChanged();
        break;
      case "error":
        // Fatal errors also close the socket, which reports them through the status.
        if (message.payload.code === "game-refused") {
          this.store.setState({ gameNotice: message.payload.message });
        }
        if (message.payload.code === "recipient-unavailable") {
          this.store.setState({
            notice:
              "That person has left the space, so the message was not sent.",
          });
        }
        break;
    }
  }

  private receiveDesk(message: DeskServerMessage): void {
    if (message.type === "desks") {
      this.store.setState({ desks: message.payload.desks });
      return;
    }
    if (message.type === "desk-open") {
      this.closeDesk();
      const { id, updates } = message.payload;
      const self = this.self();
      if (!id || !self) return;
      const user = { userId: self.userId, name: self.username };
      const doc = new Desk(id, updates, user, (out) => this.client.send(out));
      this.store.setState({ desk: { id, users: [self.userId], doc } });
      if (this.lostDesk?.id === id) {
        doc.recover(this.lostDesk.contents);
        this.lostDesk = null;
      }
      return;
    }
    const { desk } = this.store.getState();
    if (desk?.id !== message.payload.id) return;
    switch (message.type) {
      case "desk-seats": {
        const { users } = message.payload;
        desk.doc.seated(users);
        this.store.setState({ desk: { ...desk, users } });
        break;
      }
      case "desk-update":
        desk.doc.applyUpdate(message.payload.update);
        break;
      case "desk-cursor":
        desk.doc.applyCursor(message.payload.state);
        break;
      case "desk-compact":
        desk.doc.compact(message.payload.seq);
        break;
    }
  }

  private closeDesk(): void {
    this.store.getState().desk?.doc.close();
    this.store.setState({ desk: null });
  }

  private showEmote(userId: string, emoji: Emote): void {
    if (!this.store.getState().players[userId]) return;
    clearTimeout(this.emoteTimers.get(userId));
    this.store.setState((state) => ({
      emotes: { ...state.emotes, [userId]: { emoji } },
    }));
    this.emoteTimers.set(
      userId,
      setTimeout(() => this.dropEmote(userId), EMOTE_MS),
    );
  }

  private dropEmote(userId: string): void {
    clearTimeout(this.emoteTimers.get(userId));
    this.emoteTimers.delete(userId);
    this.store.setState((state) => {
      const emotes = { ...state.emotes };
      delete emotes[userId];
      return { emotes };
    });
  }

  private clearEmotes(): void {
    this.emoteTimers.forEach(clearTimeout);
    this.emoteTimers.clear();
    this.store.setState({ emotes: {} });
  }

  private async loadHistory(): Promise<void> {
    try {
      const history = await this.options.loadHistory();
      this.addMessages(
        history.map((message) => ({ ...message, channel: "space" as const })),
      );
    } catch {
      this.store.setState({ notice: "Earlier messages could not be loaded." });
    }
  }

  private addMessages(incoming: ChatMessage[]): void {
    this.store.setState((state) => ({
      messages: mergeMessages(state.messages, incoming),
    }));
  }
}

/** Message IDs sort by send time, and a message can arrive both live and from history. */
export function mergeMessages(
  current: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byId = new Map(
    [...current, ...incoming].map((message) => [message.id, message]),
  );
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).slice(-500);
}

const isWelcome = (message: ChatMessage) => message.id.endsWith("-welcome");

const facing = (user: Presence): Player => ({
  ...user,
  dir: user.dir || "down",
});

function gridOf(space: Space): Grid {
  const { width, height } = parseDimensions(space.dimensions);
  const solid = space.elements
    .filter(({ element }) => element.static)
    .map(({ x, y, element }) => ({
      x,
      y,
      width: element.width,
      height: element.height,
    }));
  return new Grid(width, height, solid);
}
