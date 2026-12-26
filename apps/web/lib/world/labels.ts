import type { Footprint } from "./grid";

const MAX_LEVELS = 3;

export const overlaps = (a: Footprint, b: Footprint) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/**
 * How far to move each name label down (negative is up) so that names do not cover
 * each other. Earlier labels keep their place. A name rises above the ones in its way
 * but not past top, or else goes below the avatar, which is `below` further down. In a
 * crowd with no free place it stays where it was.
 */
export function spreadLabels(
  labels: Footprint[],
  top: number,
  below: number,
): number[] {
  const placed: Footprint[] = [];
  return labels.map((label) => {
    const shifts = [0];
    for (let level = 1; level <= MAX_LEVELS; level++)
      if (label.y - level * label.height >= top)
        shifts.push(-level * label.height);
    shifts.push(below);
    const free = shifts.find((shift) => {
      const moved = { ...label, y: label.y + shift };
      return !placed.some((other) => overlaps(moved, other));
    });
    const shift = free ?? 0;
    placed.push({ ...label, y: label.y + shift });
    return shift;
  });
}
