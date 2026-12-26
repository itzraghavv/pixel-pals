import { describe, expect, it } from "vitest";
import { fitMinimap, minimapTile } from "../../lib/world/minimap";

const box = { width: 176, height: 132 };

describe("fitMinimap", () => {
  it("keeps the shape of the map inside the box", () => {
    expect(fitMinimap({ width: 20, height: 15 }, box)).toEqual(box);
    expect(fitMinimap({ width: 100, height: 50 }, box)).toEqual({
      width: 176,
      height: 88,
    });
    expect(fitMinimap({ width: 10, height: 40 }, box)).toEqual({
      width: 33,
      height: 132,
    });
  });

  it("never collapses a long, thin map", () => {
    expect(fitMinimap({ width: 1000, height: 1 }, box)).toEqual({
      width: 176,
      height: 8,
    });
  });
});

describe("minimapTile", () => {
  const map = { width: 20, height: 10 };
  const picture = { width: 200, height: 100 };

  it("finds the tile under a point", () => {
    expect(minimapTile({ x: 0, y: 0 }, picture, map)).toEqual({ x: 0, y: 0 });
    expect(minimapTile({ x: 105, y: 99 }, picture, map)).toEqual({
      x: 10,
      y: 9,
    });
  });

  it("stays on the map at and beyond the edges", () => {
    expect(minimapTile({ x: 200, y: -4 }, picture, map)).toEqual({
      x: 19,
      y: 0,
    });
  });
});
