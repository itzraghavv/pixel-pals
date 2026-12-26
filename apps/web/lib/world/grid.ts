export type Point = { x: number; y: number };
export type Direction = "up" | "down" | "left" | "right";
export type Footprint = Point & { width: number; height: number };

export const STEPS: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export function parseDimensions(text: string): {
  width: number;
  height: number;
} {
  const [width = 0, height = 0] = text.split("x").map(Number);
  return { width, height };
}

/** The same collision rules as the realtime service: bounds plus solid elements. */
export class Grid {
  private readonly blocked: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    solid: Footprint[],
  ) {
    this.blocked = new Uint8Array(width * height);
    for (const item of solid) {
      for (
        let y = Math.max(0, item.y);
        y < Math.min(height, item.y + item.height);
        y++
      ) {
        for (
          let x = Math.max(0, item.x);
          x < Math.min(width, item.x + item.width);
          x++
        ) {
          this.blocked[y * width + x] = 1;
        }
      }
    }
  }

  free({ x, y }: Point): boolean {
    return (
      x >= 0 &&
      y >= 0 &&
      x < this.width &&
      y < this.height &&
      !this.blocked[y * this.width + x]
    );
  }

  /** Shortest walk as single steps, or an empty list when the tile cannot be reached. */
  path(from: Point, to: Point): Direction[] {
    if (!this.free(to)) return [];
    const { width } = this;
    const at = (p: Point) => p.y * width + p.x;
    const directions = Object.keys(STEPS) as Direction[];
    const start = at(from);
    const goal = at(to);
    // Breadth first. cameBy holds 1 + the direction index used to enter each tile.
    const cameBy = new Uint8Array(this.blocked.length);
    const queue = new Int32Array(this.blocked.length);
    let size = 1;
    queue[0] = start;
    for (let i = 0; i < size && !cameBy[goal] && start !== goal; i++) {
      const tile = queue[i]!;
      directions.forEach((direction, index) => {
        const next = {
          x: (tile % width) + STEPS[direction].x,
          y: Math.floor(tile / width) + STEPS[direction].y,
        };
        if (!this.free(next) || at(next) === start || cameBy[at(next)]) return;
        cameBy[at(next)] = index + 1;
        queue[size++] = at(next);
      });
    }
    const walk: Direction[] = [];
    for (let tile = goal; cameBy[tile];) {
      const direction = directions[cameBy[tile]! - 1]!;
      walk.push(direction);
      tile -= at(STEPS[direction]);
    }
    return walk.reverse();
  }
}
