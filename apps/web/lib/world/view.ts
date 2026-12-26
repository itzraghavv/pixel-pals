import type { Point } from "./grid";

type Size = { width: number; height: number };

/**
 * The middle of the screen that keeps a target in sight without showing past the
 * edges of the map. A map smaller than the view is centered.
 */
export function keepInside(target: Point, view: Size, map: Size): Point {
  const along = (at: number, seen: number, length: number) =>
    seen >= length
      ? length / 2
      : Math.min(length - seen / 2, Math.max(seen / 2, at));
  return {
    x: along(target.x, view.width, map.width),
    y: along(target.y, view.height, map.height),
  };
}

/** Dragging may go past the edges, but the middle of the screen stays on the map. */
export function dragBy(center: Point, by: Point, map: Size): Point {
  return {
    x: Math.min(map.width, Math.max(0, center.x - by.x)),
    y: Math.min(map.height, Math.max(0, center.y - by.y)),
  };
}
