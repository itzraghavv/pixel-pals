import type { Element, Space } from "../api/client";
import type { Point } from "../world/grid";

export type Placement = Point & { key: string; element: Element };
export type Layout = { placements: Placement[]; areas: Record<string, string> };
export type History = {
  past: Layout[];
  present: Layout;
  future: Layout[];
  stroke?: number;
};

export type LayoutAction =
  | { type: "place"; element: Element; at: Point }
  | { type: "remove"; key: string }
  | { type: "paint"; at: Point; area: string | null; stroke: number }
  | { type: "undo" }
  | { type: "redo" };

export type Size = { width: number; height: number };
export const tileKey = ({ x, y }: Point) => `${x},${y}`;

export const emptyHistory = (
  present: Layout = { placements: [], areas: {} },
): History => ({
  past: [],
  present,
  future: [],
});

export function layoutOf(space: Space): Layout {
  return {
    placements: space.elements.map(({ id, x, y, element }) => ({
      key: id,
      x,
      y,
      element,
    })),
    areas: Object.fromEntries(
      space.areas.map((area) => [tileKey(area), area.areaId]),
    ),
  };
}

const covers = (p: Placement, { x, y }: Point) =>
  x >= p.x &&
  y >= p.y &&
  x < p.x + p.element.width &&
  y < p.y + p.element.height;

/** Solid elements sit above flat ones, so they are picked first. */
export function placementAt(layout: Layout, at: Point): Placement | undefined {
  const here = layout.placements.filter((p) => covers(p, at));
  return here.filter((p) => p.element.static).at(-1) ?? here.at(-1);
}

/** Elements must fit inside and may only overlap ones of the other kind, like a sofa on a rug. */
export function canPlace(
  layout: Layout,
  size: Size,
  element: Element,
  at: Point,
): boolean {
  const right = at.x + element.width;
  const bottom = at.y + element.height;
  if (at.x < 0 || at.y < 0 || right > size.width || bottom > size.height)
    return false;
  return !layout.placements.some(
    (p) =>
      p.element.static === element.static &&
      p.x < right &&
      p.y < bottom &&
      at.x < p.x + p.element.width &&
      at.y < p.y + p.element.height,
  );
}

let created = 0;

export function reduceLayout(size: Size) {
  return (history: History, action: LayoutAction): History => {
    const { past, present, future } = history;
    const commit = (next: Layout): History => ({
      past: [...past.slice(-99), present],
      present: next,
      future: [],
    });
    switch (action.type) {
      case "place": {
        if (!canPlace(present, size, action.element, action.at)) return history;
        const placement = {
          key: `new-${++created}`,
          element: action.element,
          ...action.at,
        };
        return commit({
          ...present,
          placements: [...present.placements, placement],
        });
      }
      case "remove": {
        const placements = present.placements.filter(
          (p) => p.key !== action.key,
        );
        return placements.length === present.placements.length
          ? history
          : commit({ ...present, placements });
      }
      case "paint": {
        const { x, y } = action.at;
        const key = tileKey(action.at);
        if (x < 0 || y < 0 || x >= size.width || y >= size.height)
          return history;
        if ((present.areas[key] ?? null) === action.area) return history;
        const areas = { ...present.areas };
        if (action.area) areas[key] = action.area;
        else delete areas[key];
        const next = { ...present, areas };
        // One brush stroke undoes as a whole.
        const { stroke } = action;
        return {
          ...(history.stroke === stroke
            ? { past, present: next, future: [] }
            : commit(next)),
          stroke,
        };
      }
      case "undo": {
        const previous = past.at(-1);
        return previous
          ? {
              past: past.slice(0, -1),
              present: previous,
              future: [present, ...future],
            }
          : history;
      }
      case "redo": {
        const [next, ...rest] = future;
        return next
          ? { past: [...past, present], present: next, future: rest }
          : history;
      }
    }
  };
}

export function toRequest(layout: Layout) {
  return {
    elements: layout.placements.map(({ element, x, y }) => ({
      elementId: element.id,
      x,
      y,
    })),
    areas: Object.entries(layout.areas).map(([key, areaId]) => {
      const [x = 0, y = 0] = key.split(",").map(Number);
      return { x, y, areaId };
    }),
  };
}
