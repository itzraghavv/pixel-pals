import type * as Phaser from "phaser";
import { isSheetSize } from "../sheet";
import { layoutOf } from "../editor/layout";
import { phaseAt } from "../world/focus";
import { drawDesks } from "./desks";
import { parseDimensions, type Direction, type Footprint } from "../world/grid";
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
const EMOTE_Y = -68;

/** Draws a WorldSession. It never changes the session except for click-to-walk. */
export class WorldScene extends TileScene {
  private readonly actors = new Map<string, Actor>();
  private ring?: Phaser.GameObjects.Graphics;
  private following: string | null = null;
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
      events.on("focus-user", (id) => this.follow(id)),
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
    this.input.on("pointerup", (pointer: Phaser.Input.Pointer) => {
      if (pointer.getDistance() > 12) return;
      const { x, y } = pointer.positionToCamera(
        this.cameras.main,
      ) as Phaser.Math.Vector2;
      this.session.walkTo({ x: Math.floor(x / TILE), y: Math.floor(y / TILE) });
    });
    this.drawSpace();
    this.reset();
    this.drawTables();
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

  override update(time: number): void {
    const { focus } = this.session.store.getState();
    const phase = focus ? phaseAt(focus, Date.now()).name : null;
    if (phase !== this.focusPhase) this.paintLabels();
    for (const actor of this.actors.values()) {
      actor.body.setDepth(10.5 + actor.body.y);
      if (actor.emote) this.placeEmote(actor.body, actor.emote);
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
    const actor = this.actors.get(id);
    if (!actor || this.following === id) return;
    this.following = id;
    this.cameras.main.startFollow(actor.body, true, 0.18, 0.18, 0, TILE / 2);
  }

  private place(player: Player, snap: boolean): void {
    const actor = this.actors.get(player.userId) ?? this.addActor(player);
    const isSelf = player.userId === this.session.store.getState().selfId;
    if (isSelf && !snap) this.follow(player.userId);
    this.dress(actor, player.avatarUrl);
    actor.dir = player.dir;
    const x = (player.x + 0.5) * TILE;
    const y = (player.y + 1) * TILE;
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
      .text(0, -50, player.username, {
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
      this.cameras.main.stopFollow();
      const { selfId } = this.session.store.getState();
      if (selfId && selfId !== id) this.follow(selfId);
    }
  }

  /** Above the name, or beside the avatar where the map has no room above. */
  private placeEmote(
    body: Phaser.GameObjects.Container,
    emote: Phaser.GameObjects.Text,
  ): void {
    const lowest = this.cameras.main.getBounds().y - body.y + emote.height;
    if (lowest <= EMOTE_Y + 4) {
      emote.setPosition(0, EMOTE_Y);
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
        .text(0, EMOTE_Y, emote.emoji, {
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
