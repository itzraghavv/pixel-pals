import type { Point } from "./grid";

type Size = { width: number; height: number };

/** The largest picture of the map that fits the box, keeping its shape. */
export function fitMinimap(map: Size, box: Size) {
  const scale = Math.min(box.width / map.width, box.height / map.height);
  // A very long, thin map still needs something to click on.
  return {
    width: Math.max(8, Math.round(map.width * scale)),
    height: Math.max(8, Math.round(map.height * scale)),
  };
}

/** The tile under a point of the picture, given in the picture's own pixels. */
export function minimapTile(point: Point, picture: Size, map: Size): Point {
  const along = (at: number, length: number, tiles: number) =>
    Math.min(
      tiles - 1,
      Math.max(0, Math.floor((at / Math.max(1, length)) * tiles)),
    );
  return {
    x: along(point.x, picture.width, map.width),
    y: along(point.y, picture.height, map.height),
  };
}
