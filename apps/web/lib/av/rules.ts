import type { Point } from "../world/grid";
import type { RoomState } from "../world/session";

/**
 * Who may receive this user's camera and microphone. Nobody while the space
 * connection is down, because the last known group can be out of date.
 */
export function audience(
  state: Pick<RoomState, "status" | "nearby" | "selfId">,
): string[] {
  if (state.status !== "connected") return [];
  return state.nearby.filter((id) => id !== state.selfId).sort();
}

/**
 * Full volume beside you, fading with tile distance. A group can chain further
 * than the proximity radius, so the volume never reaches silence.
 */
export function volumeAt(from: Point, to: Point): number {
  const tiles = Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y));
  return Math.max(0.25, 1 - Math.max(0, tiles - 1) * 0.25);
}

/** LiveKit's address: given in full, or as a path on the web app's own origin. */
export function signalUrl(url: string, origin: string): string {
  return url.startsWith("/") ? origin.replace(/^http/, "ws") + url : url;
}
