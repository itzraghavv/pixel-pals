import { describe, expect, it } from "vitest";
import { fitMinimap } from "../../lib/world/minimap";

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
