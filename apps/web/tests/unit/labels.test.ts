import { describe, expect, it } from "vitest";
import { overlaps, spreadLabels } from "../../lib/world/labels";

const label = (x: number, y = 100) => ({ x, y, width: 60, height: 16 });
const spread = (labels: ReturnType<typeof label>[], top = 0) =>
  spreadLabels(labels, top, 66);

describe("spreadLabels", () => {
  it("leaves names alone that do not touch", () => {
    expect(spread([label(0), label(60), label(0, 116)])).toEqual([0, 0, 0]);
  });

  it("stacks names upwards and keeps the first in place", () => {
    expect(spread([label(0), label(32), label(16)])).toEqual([0, -16, -32]);
  });

  it("goes below the avatar when the map has no room above", () => {
    expect(spread([label(0, 5), label(32, 5)])).toEqual([0, 66]);
  });

  it("never leaves two names overlapping in a small group", () => {
    const labels = [label(0), label(32), label(64), label(32, 132), label(0)];
    const moved = spread(labels).map((shift, i) => ({
      ...labels[i]!,
      y: labels[i]!.y + shift,
    }));
    for (const [i, a] of moved.entries())
      for (const b of moved.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
  });

  it("stays put in a crowd with no free place", () => {
    expect(spread(Array.from({ length: 6 }, () => label(0)))).toEqual([
      0, -16, -32, -48, 66, 0,
    ]);
  });
});
