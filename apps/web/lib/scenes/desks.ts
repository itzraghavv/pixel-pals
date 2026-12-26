import type * as Phaser from "phaser";
import type { DeskView } from "../world/desk";
import { TILE } from "./tile-scene";

/** A small table with a screen, drawn on each desk's tile. */
export function drawDesks(
  layer: Phaser.GameObjects.Graphics,
  desks: DeskView[],
): void {
  layer.clear();
  for (const desk of desks) {
    const x = desk.x * TILE;
    const y = desk.y * TILE;
    layer.fillStyle(0x1d2b3a).fillRect(x + 2, y + 10, TILE - 4, TILE - 12);
    layer.fillStyle(0xb98257).fillRect(x + 4, y + 12, TILE - 8, TILE - 18);
    layer.fillStyle(0x1d2b3a).fillRect(x + 7, y + 2, 18, 14);
    layer.fillStyle(0x9fe0f0).fillRect(x + 9, y + 4, 14, 9);
  }
}
