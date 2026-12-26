import { expect, test } from "vitest";
import { Grid, parseDimensions } from "../../lib/world/grid";

test("collision covers the whole footprint and the bounds", () => {
  const grid = new Grid(5, 4, [{ x: 1, y: 1, width: 2, height: 2 }]);
  expect(grid.free({ x: 0, y: 0 })).toBe(true);
  expect(grid.free({ x: 2, y: 2 })).toBe(false);
  expect(grid.free({ x: 3, y: 2 })).toBe(true);
  for (const p of [
    { x: -1, y: 0 },
    { x: 5, y: 0 },
    { x: 0, y: 4 },
  ])
    expect(grid.free(p)).toBe(false);
});

test("paths walk around obstacles", () => {
  const grid = new Grid(3, 3, [{ x: 1, y: 0, width: 1, height: 2 }]);
  expect(grid.path({ x: 0, y: 0 }, { x: 2, y: 0 })).toEqual([
    "down",
    "down",
    "right",
    "right",
    "up",
    "up",
  ]);
  expect(grid.path({ x: 0, y: 0 }, { x: 0, y: 0 })).toEqual([]);
  expect(grid.path({ x: 0, y: 0 }, { x: 1, y: 1 })).toEqual([]);
  const split = new Grid(3, 1, [{ x: 1, y: 0, width: 1, height: 1 }]);
  expect(split.path({ x: 0, y: 0 }, { x: 2, y: 0 })).toEqual([]);
});

test("dimensions", () =>
  expect(parseDimensions("20x14")).toEqual({ width: 20, height: 14 }));
