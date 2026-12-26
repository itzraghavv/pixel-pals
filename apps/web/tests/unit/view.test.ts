import { describe, expect, it } from "vitest";
import { dragBy, keepInside } from "../../lib/world/view";

const map = { width: 1000, height: 600 };

describe("keepInside", () => {
  const view = { width: 400, height: 200 };

  it("follows the target in the middle of the map", () => {
    expect(keepInside({ x: 500, y: 300 }, view, map)).toEqual({
      x: 500,
      y: 300,
    });
  });

  it("stops at the edges", () => {
    expect(keepInside({ x: 10, y: 590 }, view, map)).toEqual({
      x: 200,
      y: 500,
    });
  });

  it("centers each side of the map that fits on screen", () => {
    expect(
      keepInside({ x: 10, y: 10 }, { width: 2000, height: 200 }, map),
    ).toEqual({ x: 500, y: 100 });
  });
});

describe("dragBy", () => {
  it("moves the map with the pointer", () => {
    expect(dragBy({ x: 500, y: 300 }, { x: 50, y: -20 }, map)).toEqual({
      x: 450,
      y: 320,
    });
  });

  it("never loses the map", () => {
    expect(dragBy({ x: 500, y: 300 }, { x: 9000, y: -9000 }, map)).toEqual({
      x: 0,
      y: 600,
    });
  });
});
