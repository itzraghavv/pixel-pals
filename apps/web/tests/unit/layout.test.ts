import { expect, test } from "vitest";
import type { Element } from "../../lib/api/client";
import {
  canPlace,
  emptyHistory,
  placementAt,
  reduceLayout,
  toRequest,
} from "../../lib/editor/layout";

const element = (
  id: string,
  width: number,
  height: number,
  solid: boolean,
): Element => ({
  id,
  width,
  height,
  static: solid,
  imageUrl: "/x.png",
});
const desk = element("desk", 2, 1, true);
const rug = element("rug", 3, 3, false);
const size = { width: 5, height: 5 };
const reduce = reduceLayout(size);

test("placement stays inside and only overlaps the other kind", () => {
  let state = reduce(emptyHistory(), {
    type: "place",
    element: rug,
    at: { x: 0, y: 0 },
  });
  state = reduce(state, { type: "place", element: desk, at: { x: 1, y: 1 } });
  expect(state.present.placements).toHaveLength(2);
  expect(canPlace(state.present, size, desk, { x: 2, y: 1 })).toBe(false);
  expect(canPlace(state.present, size, desk, { x: 3, y: 1 })).toBe(true);
  expect(canPlace(state.present, size, desk, { x: 4, y: 0 })).toBe(false);
  expect(canPlace(state.present, size, rug, { x: -1, y: 0 })).toBe(false);
  expect(
    reduce(state, { type: "place", element: desk, at: { x: 1, y: 1 } }),
  ).toBe(state);
  expect(placementAt(state.present, { x: 1, y: 1 })?.element).toBe(desk);
  expect(placementAt(state.present, { x: 0, y: 0 })?.element).toBe(rug);
});

test("undo and redo, with a new edit clearing redo", () => {
  const placed = reduce(emptyHistory(), {
    type: "place",
    element: desk,
    at: { x: 0, y: 0 },
  });
  const undone = reduce(placed, { type: "undo" });
  expect(undone.present.placements).toHaveLength(0);
  expect(reduce(undone, { type: "redo" }).present).toEqual(placed.present);
  expect(
    reduce(undone, { type: "place", element: rug, at: { x: 0, y: 0 } }).future,
  ).toHaveLength(0);
  expect(reduce(emptyHistory(), { type: "undo" }).past).toHaveLength(0);
});

test("one brush stroke undoes as a whole", () => {
  let state = emptyHistory({ placements: [], areas: { "0,0": "a" } });
  // The first tile already has this area, so the stroke really starts at the second.
  for (const x of [0, 1, 2])
    state = reduce(state, {
      type: "paint",
      at: { x, y: 0 },
      area: "a",
      stroke: 1,
    });
  state = reduce(state, {
    type: "paint",
    at: { x: 3, y: 0 },
    area: "a",
    stroke: 2,
  });
  expect(toRequest(state.present).areas).toHaveLength(4);
  state = reduce(state, { type: "undo" });
  expect(Object.keys(state.present.areas)).toHaveLength(3);
  state = reduce(state, { type: "undo" });
  expect(state.present.areas).toEqual({ "0,0": "a" });
});
