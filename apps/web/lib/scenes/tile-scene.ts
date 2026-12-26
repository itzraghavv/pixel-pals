import * as Phaser from "phaser";
import type { Element } from "../api/client";
import type { Point } from "../world/grid";
import type { Size } from "../editor/layout";
import { floorColors } from "../floor";

export const TILE = 32;
export const UI_FONT = '"Pixelify Sans Variable", monospace';
const FALLBACK = "missing-image";
const AREA_COLORS = [0x8a6fc0, 0xf4776b, 0x3f93b5, 0xffcf56];

export type Drawable = Point & { key: string; element: Element };

/** Floor, elements, private areas and a camera that respects the map edges. */
export class TileScene extends Phaser.Scene {
  protected size: Size = { width: 1, height: 1 };
  private floor?: Phaser.GameObjects.TileSprite;
  private areaLayer?: Phaser.GameObjects.Graphics;
  private readonly drawn = new Map<
    string,
    { image: Phaser.GameObjects.Image; url: string }
  >();
  private readonly waiting = new Map<string, (() => void)[]>();
  private userZoom = 1.5;

  create(): void {
    this.areaLayer = this.add.graphics().setDepth(5);
    const missing = this.make.graphics({}, false);
    missing
      .fillStyle(0x8b9dbb)
      .fillRect(0, 0, 32, 32)
      .lineStyle(2, 0x1d2b3a)
      .strokeRect(1, 1, 30, 30);
    missing.generateTexture(FALLBACK, 32, 32).destroy();

    const settle = (url: string) => {
      this.waiting.get(url)?.forEach((ready) => ready());
      this.waiting.delete(url);
    };
    this.load.on("filecomplete", settle);
    this.load.on("loaderror", (file: { key: string }) => settle(file.key));
    this.scale.on("resize", this.fitCamera, this);
    this.input.on("wheel", (_p: unknown, _o: unknown, _x: number, dy: number) =>
      this.zoomBy(dy > 0 ? 1 / 1.15 : 1.15),
    );
    this.events.once("shutdown", () =>
      this.scale.off("resize", this.fitCamera, this),
    );
  }

  zoomBy(factor: number): void {
    this.userZoom = Phaser.Math.Clamp(this.userZoom * factor, 0.5, 4);
    this.fitCamera();
  }

  tileAt(clientX: number, clientY: number): Point {
    const box = this.game.canvas.getBoundingClientRect();
    const ratio = this.scale.width / box.width;
    const world = this.cameras.main.getWorldPoint(
      (clientX - box.left) * ratio,
      (clientY - box.top) * ratio,
    );
    return { x: Math.floor(world.x / TILE), y: Math.floor(world.y / TILE) };
  }

  protected setSize(size: Size, items: Drawable[]): void {
    this.size = size;
    const [a, b] = floorColors(items.map((item) => item.element));
    // Two by two tiles, repeated: the cost of a frame does not depend on the map size.
    const key = `floor-${a}-${b}`;
    if (!this.textures.exists(key)) {
      this.make
        .graphics({}, false)
        .fillStyle(a)
        .fillRect(0, 0, TILE * 2, TILE * 2)
        .fillStyle(b)
        .fillRect(0, 0, TILE, TILE)
        .fillRect(TILE, TILE, TILE, TILE)
        .generateTexture(key, TILE * 2, TILE * 2)
        .destroy();
    }
    const width = size.width * TILE;
    const height = size.height * TILE;
    if (
      this.floor?.texture.key !== key ||
      this.floor.width !== width ||
      this.floor.height !== height
    ) {
      this.floor?.destroy();
      this.floor = this.add
        .tileSprite(0, 0, width, height, key)
        .setOrigin(0)
        .setDepth(-2);
    }
    this.fitCamera();
  }

  protected drawElements(items: Drawable[]): void {
    const keep = new Set(items.map((item) => item.key));
    for (const [key, { image }] of this.drawn) {
      if (keep.has(key)) continue;
      image.destroy();
      this.drawn.delete(key);
    }
    for (const item of items) {
      const { element, x, y } = item;
      const existing = this.drawn.get(item.key);
      if (existing?.url === element.imageUrl) {
        existing.image.setPosition(x * TILE, y * TILE);
        continue;
      }
      existing?.image.destroy();
      const image = this.add
        .image(x * TILE, y * TILE, FALLBACK)
        .setOrigin(0)
        .setVisible(false);
      image.setDepth(
        element.static ? 10 + (y + element.height) * TILE : y / 10_000,
      );
      this.drawn.set(item.key, { image, url: element.imageUrl });
      this.withTexture(element.imageUrl, (texture) => {
        if (!image.scene) return;
        image
          .setTexture(texture)
          .setDisplaySize(element.width * TILE, element.height * TILE)
          .setVisible(true);
      });
    }
  }

  protected drawAreas(areas: { x: number; y: number; areaId: string }[]): void {
    const layer = this.areaLayer?.clear();
    const ids = [...new Set(areas.map((area) => area.areaId))].sort();
    for (const { x, y, areaId } of areas) {
      layer?.fillStyle(
        AREA_COLORS[ids.indexOf(areaId) % AREA_COLORS.length]!,
        0.28,
      );
      layer?.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
  }

  /** Loads an image once and passes its texture key, or a placeholder if it fails. */
  protected withTexture(url: string, use: (texture: string) => void): void {
    if (!url) return use(FALLBACK);
    if (this.textures.exists(url)) return use(url);
    const ready = () => use(this.textures.exists(url) ? url : FALLBACK);
    const queue = this.waiting.get(url);
    if (queue) {
      queue.push(ready);
      return;
    }
    this.waiting.set(url, [ready]);
    this.load.image(url, url);
    if (!this.load.isLoading()) this.load.start();
  }

  protected fitCamera(): void {
    const camera = this.cameras?.main;
    if (!camera) return;
    camera.setZoom(this.userZoom * window.devicePixelRatio);
    // Bounds stop at the map edges, or center a map smaller than the screen.
    const mapWidth = this.size.width * TILE;
    const mapHeight = this.size.height * TILE;
    const width = Math.max(mapWidth, camera.width / camera.zoom);
    const height = Math.max(mapHeight, camera.height / camera.zoom);
    camera.setBounds(
      (mapWidth - width) / 2,
      (mapHeight - height) / 2,
      width,
      height,
    );
  }
}

/** Mounts a scene in an element, sized to it at full device resolution. */
export function mountGame(
  parent: HTMLElement,
  scene: Phaser.Scene,
): () => void {
  const measure = () => ({
    width: Math.max(
      1,
      Math.round(parent.clientWidth * window.devicePixelRatio),
    ),
    height: Math.max(
      1,
      Math.round(parent.clientHeight * window.devicePixelRatio),
    ),
  });
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    ...measure(),
    pixelArt: true,
    backgroundColor: "#1d2b3a",
    scale: { mode: Phaser.Scale.NONE, zoom: 1 / window.devicePixelRatio },
    // React owns the keyboard, so typing in chat never moves the player.
    input: { keyboard: false },
    audio: { noAudio: true },
    loader: { crossOrigin: "anonymous" },
    banner: false,
    scene,
  });
  const observer = new ResizeObserver(() => {
    const { width, height } = measure();
    // Zoom comes last: at a zoom of 1, resize alone leaves the canvas styled at its
    // old size, so the map is stretched into a corner and clicks miss their tile.
    game.scale.resize(width, height);
    game.scale.setZoom(1 / window.devicePixelRatio);
  });
  observer.observe(parent);
  return () => {
    observer.disconnect();
    game.destroy(true);
  };
}
