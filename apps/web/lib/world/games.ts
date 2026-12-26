import type { Point } from "./grid";

/** How close you must stand to a table to play at it. Matches the server. */
export const GAME_REACH = 2;

export type GameKind = "tictactoe" | "quiz";
export type GameStatus = "waiting" | "playing" | "reveal" | "done";

export type Station = Point & {
  id: string;
  kind: GameKind;
  ownerId: string;
  players: string[];
  status: GameStatus;
  winners: string[];
  deadline?: string;
  board?: string[];
  turn?: string;
  playerX?: string;
  question?: { number: number; of: number; text: string; choices: string[] };
  answered?: string[];
  correct?: number;
  scores?: Record<string, number>;
};

export type Tag = {
  status: "waiting" | "playing" | "done";
  players: string[];
  it?: string;
  deadline?: string;
  seconds: Record<string, number>;
  /** `seconds` is complete up to here; whoever is it has more since. */
  countedAt: string;
  winners: string[];
};

export type GamesState = {
  stations: Station[];
  tag: Tag | null;
  serverTime: string;
};

/** Server state with deadlines moved onto this device's clock. */
export type Games = {
  stations: (Station & { endsAt: number | null })[];
  tag: (Tag & { endsAt: number | null; countedFrom: number }) | null;
};

export type GameAction =
  | { action: "place"; game: GameKind }
  | { action: "sit" | "leave" | "start"; game: "tag" }
  | { action: "sit" | "leave" | "start" | "remove"; id: string }
  | { action: "mark"; id: string; cell: number }
  | { action: "answer"; id: string; choice: number };

export function gamesFrom(state: GamesState, now: number): Games {
  const skew = now - Date.parse(state.serverTime);
  const timed = <T extends { deadline?: string }>(game: T) => ({
    ...game,
    endsAt: game.deadline ? Date.parse(game.deadline) + skew : null,
  });
  return {
    stations: state.stations.map(timed),
    tag: state.tag && {
      ...timed(state.tag),
      countedFrom: Date.parse(state.tag.countedAt) + skew,
    },
  };
}

/** How long someone has been it, counting up while they still are. */
export function secondsAsIt(
  tag: NonNullable<Games["tag"]>,
  userId: string,
  now: number,
): number {
  const counted = tag.seconds[userId] ?? 0;
  if (tag.status !== "playing" || tag.it !== userId) return counted;
  const until = Math.min(now, tag.endsAt ?? now);
  return counted + Math.max(0, until - tag.countedFrom) / 1000;
}

export const withinReach = (a: Point, b: Point) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= GAME_REACH;

/** The first seat plays X, and keeps it on a finished board after leaving. */
export const markOf = (station: Station, userId: string) =>
  userId === (station.playerX ?? station.players[0]) ? "X" : "O";

export const secondsLeft = (endsAt: number, now: number) =>
  Math.max(0, Math.ceil((endsAt - now) / 1000));
