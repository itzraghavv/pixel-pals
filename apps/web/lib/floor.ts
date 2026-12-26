import type { Element } from "./api/client";

export const GRASS = [0xa5d68b, 0x9ccf84] as const;
export const WOOD = [0xe9d3ae, 0xe2c99f] as const;

// Spaces do not store a floor, so planting anything from the garden set makes it grass.
const OUTDOORS =
  /\/assets\/elements\/(hedge|tree|pond|path|flowers|bench)\.png$/;

export function floorColors(elements: Element[]): readonly [number, number] {
  return elements.some((element) => OUTDOORS.test(element.imageUrl))
    ? GRASS
    : WOOD;
}
