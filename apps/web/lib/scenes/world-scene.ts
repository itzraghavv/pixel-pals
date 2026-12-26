import type * as Phaser from "phaser";
import { isSheetSize } from "../sheet";
import { layoutOf } from "../editor/layout";
import { phaseAt } from "../world/focus";
import { drawDesks } from "./desks";
import {
  parseDimensions,
  type Direction,
  type Footprint,
  type Point,
} from "../world/grid";
import { spreadLabels } from "../world/labels";
import { dragBy, keepInside } from "../world/view";
import {
  NEARBY_RADIUS,
  STEP_MS,
  type Player,
  type RoomState,
  type WorldSession,
} from "../world/session";
import { TILE, TileScene, UI_FONT } from "./tile-scene";

const ROWS: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };
const REMOTE_MS = 120;
/** How far a press may wander, in canvas pixels, and still be a click. */
const CLICK_SLOP = 12;
/** The view returns to you when you walk this close to its edge, or past it. */
const EDGE = TILE * 1.5;

type Actor = {
  body: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  texture: string | null;
  sheet: boolean;
  dir: Direction;
  walkingUntil: number;
  pal: Phaser.GameObjects.Image | null;
  /** Where the pal is heading: the tile its owner just left. */
  palAt: { x: number; y: number };
  emote: Phaser.GameObjects.Text | null;
  tile: string;
};

const PAL_SIZE = TILE * 0.75;
/** Where the bottom of a name sits, from the avatar's feet. */
const LABEL_Y = -50;
const EMOTE_GAP = 18;

/** Draws a WorldSession. It never changes the session except for click-to-walk. */
export class WorldScene extends TileScene {
  private readonly actors = new Map<string, Actor>();
  private ring?: Phaser.GameObjects.Graphics;
  private following: string | null = null;
  /** The point of the map in the middle of the screen. */
  private center: Point | null = null;
  /** The view was dragged, so it stays where it was put. */
  private dragged = false;
  private stopListening: (() => void)[] = [];
  private focusPhase: "focus" | "break" | null = null;
  private tables: Phaser.GameObjects.Container[] = [];

  constructor(private readonly session: WorldSession) {
    super("world");
  }

  override create(): void {
    super.create();
    this.ring = this.add.graphics().setDepth(6);
    this.ring.lineStyle(2, 0xffffff, 0.75);
    const reach = (NEARBY_RADIUS + 0.5) * TILE;
    this.ring.strokeRoundedRect(-reach, -reach, reach * 2, reach * 2, 8);
    this.ring.setVisible(false);
    const desks = this.add.graphics().setDepth(6);

    const { events, store } = this.session;
    this.stopListening = [
      events.on("reset", () => this.reset()),
      events.on("joined", (player) => this.place(player, true)),
      events.on("moved", ({ player, snap }) => this.place(player, snap)),
      events.on("left", (id) => this.remove(id)),
      events.on("layout", () => this.drawSpace()),
      events.on("focus-user", (id) => {
        this.dragged = false;
        this.follow(id);
      }),
      events.on("pal-changed", (player) => this.dressPal(player)),
      events.on("cared", ({ userId, action }) => this.react(userId, action)),
      store.subscribe((state, previous) => {
        if (state.nearby !== previous.nearby || state.focus !== previous.focus)
          this.paintLabels();
        if (state.desks !== previous.desks) drawDesks(desks, state.desks);
        if (state.games !== previous.games) {
          this.drawTables();
          this.paintLabels();
        }
        if (state.emotes !== previous.emotes) this.paintEmotes(previous.emotes);
      }),
    ];
    drawDesks(desks, store.getState().desks);
    this.events.once("shutdown", this.stop, this);
    this.events.once("destroy", this.stop, this);
    this.cameras.main.setRoundPixels(true);
    this.listenToPointer();
    this.drawSpace();
    this.reset();
    this.drawTables();
  }

  /** A drag moves the view; a press that stays put walks there. */
  private listenToPointer(): void {
    // Only the first finger drags.
    let held: Phaser.Input.Pointer | null = null;
    let moved = false;
    let last: Point = { x: 0, y: 0 };
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (held?.isDown) return;
      held = pointer;
      moved = false;
      last = { x: pointer.x, y: pointer.y };
    });
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (pointer !== held || !pointer.isDown || !this.center) return;
      // After the page changes, Chrome can send a move of its own during a press, at
      // an old position and with no button held. It is not part of the drag.
      if (!pointer.wasTouch && !(pointer.event as MouseEvent).buttons) return;
      if (!moved && pointer.getDistance() <= CLICK_SLOP) return;
      // From the last real move, or from the press, so the map does not lag behind.
      const from = last;
      last = { x: pointer.x, y: pointer.y };
      moved = true;
      this.dragged = true;
      this.game.canvas.style.cursor = "grabbing";
      const { zoom } = this.cameras.main;
      this.center = dragBy(
        this.center,
        { x: (pointer.x - from.x) / zoom, y: (pointer.y - from.y) / zoom },
        this.mapSize(),
      );
    });
    const release = (pointer: Phaser.Input.Pointer) => {
      if (pointer !== held) return false;
      held = null;
      this.game.canvas.style.cursor = "";
      return !moved;
    };
    this.input.on("pointerupoutside", release);
    this.input.on("pointerup", (pointer: Phaser.Input.Pointer) => {
      if (!release(pointer)) return;
      const { x, y } = pointer.positionToCamera(
        this.cameras.main,
      ) as Phaser.Math.Vector2;
      this.session.walkTo({ x: Math.floor(x / TILE), y: Math.floor(y / TILE) });
    });
  }

  private mapSize() {
    return { width: this.size.width * TILE, height: this.size.height * TILE };
  }

  private viewSize() {
    const { width, height, zoom } = this.cameras.main;
    return { width: width / zoom, height: height / zoom };
  }

  protected override fitCamera(): void {
    super.fitCamera();
    if (!this.cameras?.main) return;
    // moveCamera keeps to the edges itself, because a drag may go past them.
    this.cameras.main.useBounds = false;
    if (this.center && !this.dragged)
      this.center = keepInside(this.center, this.viewSize(), this.mapSize());
  }

  /** Glides after the person being followed, unless the view was dragged. */
  private moveCamera(): void {
    const body = this.actors.get(this.following ?? "")?.body;
    if (body && !(this.dragged && this.center)) {
      const goal = keepInside(
        { x: body.x, y: body.y - TILE / 2 },
        this.viewSize(),
        this.mapSize(),
      );
      const from = this.center ?? goal;
      this.center = {
        x: from.x + (goal.x - from.x) * 0.18,
        y: from.y + (goal.y - from.y) * 0.18,
      };
    }
    if (this.center) this.cameras.main.centerOn(this.center.x, this.center.y);
  }

  /** Whether a point of the map is on screen and clear of the edges. */
  private inView({ x, y }: Point): boolean {
    if (!this.center) return false;
    const { width, height } = this.viewSize();
    return (
      Math.abs(x - this.center.x) < width / 2 - EDGE &&
      Math.abs(y - this.center.y) < height / 2 - EDGE
    );
  }

  /** The part of the map on screen, in tiles, for the minimap. */
  view(): Footprint | null {
    // The camera only exists once Phaser has booted the scene.
    const seen = this.cameras?.main.worldView;
    if (!seen?.width) return null;
    return {
      x: seen.x / TILE,
      y: seen.y / TILE,
      width: seen.width / TILE,
      height: seen.height / TILE,
    };
  }

  /** Your avatar and name on screen, in CSS pixels of the page. */
  selfBox(): Footprint | null {
    const self = this.actors.get(this.session.store.getState().selfId ?? "");
    if (!self) return null;
    const { worldView, zoom } = this.cameras.main;
    const canvas = this.game.canvas.getBoundingClientRect();
    const scale = zoom / window.devicePixelRatio;
    const width = Math.max(TILE, self.label.width);
    const height = self.label.height - self.label.y;
    return {
      x: canvas.x + (self.body.x - width / 2 - worldView.x) * scale,
      y: canvas.y + (self.body.y - height - worldView.y) * scale,
      width: width * scale,
      height: height * scale,
    };
  }

  override update(time: number): void {
    const { focus } = this.session.store.getState();
    const phase = focus ? phaseAt(focus, Date.now()).name : null;
    if (phase !== this.focusPhase) this.paintLabels();
    this.placeLabels();
    for (const actor of this.actors.values()) {
      actor.body.setDepth(10.5 + actor.body.y);
      if (actor.emote) this.placeEmote(actor, actor.emote);
      // A small hop while the owner walks.
      actor.pal
        ?.setDepth(10.4 + actor.pal.y)
        .setDisplayOrigin(
          8 * 2,
          16 * 2 +
            (time < actor.walkingUntil ? (Math.floor(time / 110) % 2) * 4 : 0),
        );
      if (!actor.sheet) continue;
      const frame =
        time < actor.walkingUntil ? (Math.floor(time / 110) % 2) * 2 : 1;
      actor.sprite.setFrame(ROWS[actor.dir] * 3 + frame);
    }
    const self = this.actors.get(this.session.store.getState().selfId ?? "");
    this.ring?.setVisible(Boolean(self));
    if (self) this.ring?.setPosition(self.body.x, self.body.y - TILE / 2);
    this.moveCamera();
  }

  private stop(): void {
    this.stopListening.forEach((stop) => stop());
    this.stopListening = [];
  }

  private drawSpace(): void {
    const { space } = this.session;
    const { placements } = layoutOf(space);
    this.setSize(parseDimensions(space.dimensions), placements);
    this.drawElements(placements);
    this.drawAreas(space.areas);
  }

  private reset(): void {
    const { players, selfId } = this.session.store.getState();
    for (const id of this.actors.keys()) if (!players[id]) this.remove(id);
    for (const player of Object.values(players)) {
      this.place(player, true);
      this.dressPal(player);
    }
    this.paintLabels();
    if (selfId) this.follow(selfId);
  }

  /** Game tables are drawn over the floor and under the people. */
  private drawTables(): void {
    this.tables.forEach((table) => table.destroy());
    const stations = this.session.store.getState().games?.stations ?? [];
    this.tables = stations.map(({ x, y, kind }) => {
      const top = this.add
        .rectangle(0, 0, TILE - 4, TILE - 8, 0x9a6b4f)
        .setStrokeStyle(2, 0x1d2b3a);
      const sign = this.add
        .text(0, 0, kind === "quiz" ? "?" : "#", {
          fontFamily: UI_FONT,
          fontSize: "18px",
          color: "#ffffff",
        })
        .setOrigin(0.5)
        .setResolution(4);
      return this.add
        .container((x + 0.5) * TILE, (y + 0.5) * TILE, [top, sign])
        .setDepth(10.3 + y * TILE);
    });
  }

  private follow(id: string): void {
    if (this.actors.has(id)) this.following = id;
  }

  private place(player: Player, snap: boolean): void {
    const actor = this.actors.get(player.userId) ?? this.addActor(player);
    const isSelf = player.userId === this.session.store.getState().selfId;
    this.dress(actor, player.avatarUrl);
    actor.dir = player.dir;
    const x = (player.x + 0.5) * TILE;
    const y = (player.y + 1) * TILE;
    if (isSelf && !snap) {
      this.follow(player.userId);
      if (!this.inView({ x, y })) this.dragged = false;
    }
    this.tweens.killTweensOf(actor.body);
    const from = { x: actor.body.x, y: actor.body.y };
    const tile = `${player.x},${player.y}`;
    const moved = tile !== actor.tile;
    actor.tile = tile;
    const distance = Math.max(
      Math.abs(actor.body.x - x),
      Math.abs(actor.body.y - y),
    );
    if (snap || distance > TILE * 2) {
      actor.body.setPosition(x, y);
      actor.walkingUntil = 0;
      this.movePal(actor, { x: x - PAL_SIZE, y }, 0);
      return;
    }
    if (!distance) return;
    const duration = isSelf ? STEP_MS : REMOTE_MS;
    // Outlast the tween slightly so held keys walk without a standing frame.
    actor.walkingUntil = this.time.now + duration + 60;
    this.tweens.add({ targets: actor.body, x, y, duration });
    // Turning towards a wall mid-step must not pull the pal under its owner.
    if (moved) this.movePal(actor, from, duration);
  }

  private addActor(player: Player): Actor {
    const shadow = this.add.ellipse(0, -3, 20, 8, 0x1d2b3a, 0.25);
    const sprite = this.add
      .image(0, 0, "missing-image")
      .setOrigin(0.5, 1)
      .setVisible(false);
    const label = this.add
      .text(0, LABEL_Y, player.username, {
        fontFamily: UI_FONT,
        fontSize: "12px",
        color: "#ffffff",
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5, 1)
      .setResolution(4);
    const body = this.add.container(0, 0, [shadow, sprite, label]);
    const actor: Actor = {
      body,
      sprite,
      label,
      texture: null,
      sheet: false,
      dir: player.dir,
      walkingUntil: 0,
      pal: null,
      palAt: { x: 0, y: 0 },
      emote: null,
      tile: `${player.x},${player.y}`,
    };
    body.setPosition((player.x + 0.5) * TILE, (player.y + 1) * TILE);
    this.actors.set(player.userId, actor);
    actor.palAt = { x: body.x - PAL_SIZE, y: body.y };
    this.dressPal(player);
    this.paintLabels();
    return actor;
  }

  private dress(actor: Actor, url: string): void {
    if (actor.texture === url) return;
    actor.texture = url;
    this.withTexture(url, (key) => {
      if (!actor.sprite.scene || actor.texture !== url) return;
      const texture = this.textures.get(key);
      const { width, height } = texture.getSourceImage();
      actor.sheet = isSheetSize(width, height);
      if (actor.sheet && texture.frameTotal === 1) {
        const w = width / 3;
        const h = height / 4;
        for (let i = 0; i < 12; i++)
          texture.add(i, 0, (i % 3) * w, Math.floor(i / 3) * h, w, h);
      }
      actor.sprite
        .setTexture(key, actor.sheet ? 1 : undefined)
        .setVisible(true);
      if (actor.sheet) actor.sprite.setDisplaySize(TILE, TILE * 1.5);
      else actor.sprite.setDisplaySize(TILE, (TILE * height) / width);
    });
  }

  private movePal(
    actor: Actor,
    to: { x: number; y: number },
    duration: number,
  ): void {
    actor.palAt = to;
    if (!actor.pal) return;
    this.tweens.killTweensOf(actor.pal);
    if (duration) this.tweens.add({ targets: actor.pal, ...to, duration });
    else actor.pal.setPosition(to.x, to.y);
  }

  private dressPal({ userId, pal }: Player): void {
    const actor = this.actors.get(userId);
    if (!actor || !pal) return;
    const url = `/assets/pals/${pal.species}.png`;
    this.withTexture(url, (key) => {
      if (this.actors.get(userId) !== actor) return;
      actor.pal ??= this.add.image(actor.palAt.x, actor.palAt.y, key);
      actor.pal.setTexture(key).setDisplaySize(PAL_SIZE, PAL_SIZE);
    });
  }

  /** Floats a word over a pal that was just petted or fed. */
  private react(userId: string, action: "pet" | "feed"): void {
    const pal = this.actors.get(userId)?.pal;
    if (!pal) return;
    const word = this.add
      .text(pal.x, pal.y - PAL_SIZE, action === "pet" ? "♥" : "yum!", {
        fontFamily: UI_FONT,
        fontSize: "16px",
        color: "#ffffff",
        stroke: "#c94b66",
        strokeThickness: 4,
      })
      .setOrigin(0.5, 1)
      .setResolution(4)
      .setDepth(10_000);
    this.tweens.add({
      targets: word,
      y: word.y - TILE,
      alpha: 0,
      duration: 1200,
      onComplete: () => word.destroy(),
    });
  }

  private remove(id: string): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    this.tweens.killTweensOf(actor.body);
    if (actor.emote) this.tweens.killTweensOf(actor.emote);
    actor.body.destroy();
    if (actor.pal) {
      this.tweens.killTweensOf(actor.pal);
      actor.pal.destroy();
    }
    this.actors.delete(id);
    if (this.following === id) {
      this.following = null;
      const { selfId } = this.session.store.getState();
      if (selfId && selfId !== id) this.follow(selfId);
    }
  }

  /** Moves names apart where people stand close together. Yours never moves. */
  private placeLabels(): void {
    const { selfId } = this.session.store.getState();
    const actors = [...this.actors]
      .sort(
        ([a], [b]) =>
          Number(b === selfId) - Number(a === selfId) || a.localeCompare(b),
      )
      .map(([, actor]) => actor);
    const shifts = spreadLabels(
      actors.map(({ body, label }) => ({
        x: body.x - label.width / 2,
        y: body.y + LABEL_Y - label.height,
        width: label.width,
        height: label.height,
      })),
      this.cameras.main.getBounds().y,
      // Just under the feet.
      actors[0] ? actors[0].label.height - LABEL_Y : 0,
    );
    actors.forEach(({ label }, i) => label.setY(LABEL_Y + shifts[i]!));
  }

  /** Above the name, or beside the avatar where the map has no room above. */
  private placeEmote(
    { body, label }: Actor,
    emote: Phaser.GameObjects.Text,
  ): void {
    // A name under the feet leaves the usual place free.
    const above = Math.min(LABEL_Y, label.y) - EMOTE_GAP;
    const lowest = this.cameras.main.getBounds().y - body.y + emote.height;
    if (lowest <= above + 4) {
      emote.setPosition(0, above);
      return;
    }
    const side = body.x + TILE * 1.5 > this.size.width * TILE ? -1 : 1;
    emote.setPosition(side * TILE, lowest);
  }

  /** Pops each new reaction above its sender's name, and removes expired ones. */
  private paintEmotes(previous: RoomState["emotes"]): void {
    const { emotes } = this.session.store.getState();
    for (const [id, actor] of this.actors) {
      if (emotes[id] === previous[id]) continue;
      if (actor.emote) {
        this.tweens.killTweensOf(actor.emote);
        actor.emote.destroy();
        actor.emote = null;
      }
      const emote = emotes[id];
      if (!emote) continue;
      actor.emote = this.add
        .text(0, LABEL_Y - EMOTE_GAP, emote.emoji, {
          fontFamily: UI_FONT,
          fontSize: "20px",
          color: "#1d2b3a",
          backgroundColor: "#ffffff",
          padding: { x: 5, y: 3 },
        })
        .setOrigin(0.5, 1)
        .setResolution(4)
        .setScale(0.4);
      actor.body.add(actor.emote);
      this.tweens.add({
        targets: actor.emote,
        scale: 1,
        duration: 180,
        ease: "Back.Out",
      });
    }
  }

  private paintLabels(): void {
    const { nearby, selfId, focus, players, games } =
      this.session.store.getState();
    this.focusPhase = focus ? phaseAt(focus, Date.now()).name : null;
    for (const [id, { label }] of this.actors) {
      const name = players[id]?.username ?? "";
      const status = focus?.participants.includes(id)
        ? this.focusPhase === "focus"
          ? " · focusing"
          : " · break"
        : "";
      const it = games?.tag?.it === id;
      label.setText(name + status + (it ? " · it" : ""));
      const highlighted = id === selfId || nearby.includes(id);
      label.setBackgroundColor(
        id === selfId ? "#1d2b3a" : highlighted ? "#ffcf56" : "#1d2b3a99",
      );
      label.setColor(id !== selfId && highlighted ? "#1d2b3a" : "#ffffff");
      if (it) label.setBackgroundColor("#c94b66").setColor("#ffffff");
    }
  }
}
