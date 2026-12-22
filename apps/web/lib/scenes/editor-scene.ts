import * as Phaser from "phaser";
import type { Element } from "../api/client";
import type { Layout, Placement, Size } from "../editor/layout";
import { Emitter } from "../emitter";
import type { Point } from "../world/grid";
import { TILE, TileScene } from "./tile-scene";

export type EditorEvents = {
  /** The tile under the pointer, or null when it leaves the canvas. */
  hover: Point | null;
  press: Point;
  drag: Point;
};

export class EditorScene extends TileScene {
  readonly pointer = new Emitter<EditorEvents>();
  private grid?: Phaser.GameObjects.Graphics;
  private outline?: Phaser.GameObjects.Graphics;
  private ghost?: Phaser.GameObjects.Image;
  private ready = false;

  constructor(
    private readonly mapSize: Size,
    private layout: Layout,
  ) {
    super("editor");
  }

  override create(): void {
    super.create();
    this.grid = this.add.graphics().setDepth(4).lineStyle(1, 0x1d2b3a, 0.12);
    const { width, height } = this.mapSize;
    for (let x = 0; x <= width; x++)
      this.grid.lineBetween(x * TILE, 0, x * TILE, height * TILE);
    for (let y = 0; y <= height; y++)
      this.grid.lineBetween(0, y * TILE, width * TILE, y * TILE);
    this.outline = this.add.graphics().setDepth(1_000_000);
    this.ghost = this.add
      .image(0, 0, "missing-image")
      .setOrigin(0)
      .setDepth(999_999)
      .setAlpha(0.7)
      .setVisible(false);

    const tile = (pointer: Phaser.Input.Pointer): Point => {
      const { x, y } = pointer.positionToCamera(
        this.cameras.main,
      ) as Phaser.Math.Vector2;
      return { x: Math.floor(x / TILE), y: Math.floor(y / TILE) };
    };
    let panning = false;
    this.input.mouse?.disableContextMenu();
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      panning = pointer.rightButtonDown() || pointer.middleButtonDown();
      if (!panning) this.pointer.emit("press", tile(pointer));
    });
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      const camera = this.cameras.main;
      if (pointer.isDown && panning) {
        camera.scrollX -= (pointer.x - pointer.prevPosition.x) / camera.zoom;
        camera.scrollY -= (pointer.y - pointer.prevPosition.y) / camera.zoom;
        return;
      }
      this.pointer.emit("hover", tile(pointer));
      if (pointer.isDown) this.pointer.emit("drag", tile(pointer));
    });
    this.input.on("gameout", () => this.pointer.emit("hover", null));

    this.ready = true;
    this.setSize(this.mapSize, this.layout.placements);
    this.cameras.main.centerOn((width * TILE) / 2, (height * TILE) / 2);
    this.show(this.layout);
  }

  show(layout: Layout): void {
    this.layout = layout;
    if (!this.ready) return;
    this.setSize(this.mapSize, layout.placements);
    this.drawElements(layout.placements);
    this.drawAreas(
      Object.entries(layout.areas).map(([key, areaId]) => {
        const [x = 0, y = 0] = key.split(",").map(Number);
        return { x, y, areaId };
      }),
    );
  }

  pan(dx: number, dy: number): void {
    this.cameras.main.scrollX += dx * TILE * 2;
    this.cameras.main.scrollY += dy * TILE * 2;
  }

  preview(element: Element | null, at: Point | null, valid: boolean): void {
    if (!this.ready) return;
    this.outline?.clear();
    if (!element || !at) {
      this.ghost?.setVisible(false);
      return;
    }
    const width = element.width * TILE;
    const height = element.height * TILE;
    this.outline
      ?.lineStyle(3, valid ? 0xffffff : 0xd43d3d)
      .strokeRect(at.x * TILE, at.y * TILE, width, height);
    this.withTexture(element.imageUrl, (texture) => {
      this.ghost
        ?.setTexture(texture)
        .setDisplaySize(width, height)
        .setPosition(at.x * TILE, at.y * TILE);
      this.ghost?.setTint(valid ? 0xffffff : 0xff8080).setVisible(true);
    });
  }

  select(placement: Placement | undefined): void {
    if (!this.ready) return;
    this.outline?.clear();
    if (!placement) return;
    const { x, y, element } = placement;
    this.outline
      ?.lineStyle(3, 0xffcf56)
      .strokeRect(
        x * TILE,
        y * TILE,
        element.width * TILE,
        element.height * TILE,
      );
  }
}
