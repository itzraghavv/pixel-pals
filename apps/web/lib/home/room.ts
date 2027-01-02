import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PointLight,
  Raycaster,
  RingGeometry,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  TextureLoader,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { Grid, STEPS, type Direction, type Point } from "../world/grid";
import {
  AVATARS,
  FURNITURE,
  PETS,
  ROLES,
  ROOM,
  SCENES,
  SPOTS,
  YOUR_SPOTS,
  blend,
  clamp,
  isDark,
  lookAt,
  mix,
  smooth,
  type Avatar,
  type Pet,
  type Role,
} from "./day";
import type { Mark } from "./tictactoe";

const STEP_MS = 170;
const INK = "#1a2033";
const TABLE = { x: 3, z: 2 };
const BESIDE = Object.values(STEPS);
/** The middle of a tile, in the scene's units. One tile is one unit. */
const atX = (x: number) => x - (ROOM.width - 1) / 2;
const atZ = (y: number) => y - (ROOM.height - 1) / 2;

const nearestTurn = (from: number, to: number, k: number) => {
  const full = Math.PI * 2;
  const by = ((((to - from) % full) + full * 1.5) % full) - Math.PI;
  return from + by * k;
};

/** The room on the home page, drawn from the same sprites as the real world. */
export class DayRoom {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(32, 1, 0.1, 90);
  private readonly cube = new BoxGeometry(1, 1, 1);
  private readonly materials = new Map<string, MeshLambertMaterial>();
  private readonly avatars = new Map<Avatar, Group>();
  private readonly pets = new Map<Pet, Group>();
  private readonly sky = new HemisphereLight("#ffffff", "#d9b08a", 1);
  private readonly sun = new DirectionalLight("#ffffff", 1);
  private readonly lamps: PointLight[] = [];
  private readonly shade = new MeshLambertMaterial({
    color: "#ffcf56",
    emissive: "#ffb52e",
  });
  private readonly glass = new MeshBasicMaterial();
  private readonly ring = new Mesh(
    new RingGeometry(4.86, 4.95, 4, 1),
    new MeshBasicMaterial({ transparent: true, depthWrite: false }),
  );
  private readonly marks = new Group();
  private readonly hands: Group[] = [];

  private size = { width: 1, height: 1 };
  private you: Avatar = "pip";
  private pet: Pet = "ember";
  /** The tile you stand on, and the one before it, which your pet takes. */
  private tile: Point = { ...YOUR_SPOTS[0]! };
  private last: Point = { x: 3, y: 7 };
  private shown = new Vector3();
  private petShown = new Vector3();
  private turn = YOUR_SPOTS[0]!.turn;
  private restTurn: number | null = this.turn;
  private walk: Direction[] = [];
  private held: Direction | null = null;
  private stepAt = 0;
  private current = -1;
  private instant = true;

  private constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
  }

  /** Throws when the browser has no WebGL. */
  static async create(canvas: HTMLCanvasElement): Promise<DayRoom> {
    const room = new DayRoom(canvas);
    try {
      await room.build();
      return room;
    } catch (error) {
      room.dispose();
      throw error;
    }
  }

  dispose() {
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      for (const material of [object.material].flat()) {
        if (material instanceof MeshLambertMaterial) material.map?.dispose();
        material.dispose();
      }
      if (object instanceof InstancedMesh) object.dispose();
    });
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
  }

  // Building

  private paint(color: string, glow?: string) {
    const key = color + (glow ?? "");
    let material = this.materials.get(key);
    if (!material) {
      material = new MeshLambertMaterial({ color, emissive: glow ?? "#000" });
      this.materials.set(key, material);
    }
    return material;
  }

  /** A box standing on `y`. */
  private box(
    parent: Object3D,
    [w, h, d]: [number, number, number],
    color: string,
    [x, y, z]: [number, number, number],
    glow?: string,
  ) {
    const mesh = new Mesh(this.cube, this.paint(color, glow));
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private group(x: number, z: number, turn = 0) {
    const group = new Group();
    group.position.set(x, 0, z);
    group.rotation.y = turn;
    this.scene.add(group);
    return group;
  }

  private async build() {
    this.buildShell();
    for (const x of [-4.95, -3.05]) this.buildShelf(x, -4.65);
    for (const [x, z] of [
      [5.5, -4.5],
      [-5.5, 4.5],
      [5.5, 4.5],
    ] as const)
      this.buildPlant(x, z);
    this.buildSofa(-5.4, 0.5);
    this.buildDesk(0, -3.5);
    this.buildDesk(3, -3.5);
    this.buildTable();
    this.buildLamp(-5.5, -1.5);
    this.buildLamp(5.5, -0.5);

    const texture = await new TextureLoader().loadAsync(
      "/assets/elements/rug.png",
    );
    texture.magFilter = NearestFilter;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = SRGBColorSpace;
    const rug = new Mesh(
      new PlaneGeometry(4, 3),
      new MeshLambertMaterial({ map: texture, transparent: true }),
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-2, 0.03, 0.5);
    rug.receiveShadow = true;
    this.ring.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
    this.ring.position.y = 0.06;
    this.scene.add(rug, this.ring);

    await Promise.all([
      ...AVATARS.map(async (name) =>
        this.avatars.set(name, await this.solid(`avatars/${name}`, false)),
      ),
      ...PETS.map(async (name) =>
        this.pets.set(name, await this.solid(`pals/${name}`, true)),
      ),
    ]);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, {
      left: -10,
      right: 10,
      top: 10,
      bottom: -10,
      near: 1,
      far: 50,
    });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sky, this.sun, this.sun.target);
  }

  private buildShell() {
    const shell = this.group(0, 0);
    this.box(shell, [13, 0.6, 10.6], "#c48a52", [0, -0.62, 0]);
    const boards = new InstancedMesh(
      this.cube,
      new MeshLambertMaterial(),
      ROOM.width * ROOM.height,
    );
    const place = new Matrix4();
    for (let i = 0; i < boards.count; i++) {
      const x = i % ROOM.width;
      const y = Math.floor(i / ROOM.width);
      place.makeScale(1, 0.04, 1).setPosition(atX(x), -0.01, atZ(y));
      boards.setMatrixAt(i, place);
      boards.setColorAt(i, new Color((x + y) % 2 ? "#f0d6a8" : "#e4c08a"));
    }
    boards.receiveShadow = true;
    shell.add(boards);

    // Two walls are cut away so you can see in.
    this.box(shell, [13, 3.1, 0.5], "#8fa3c8", [0, -0.02, -5.25]);
    this.box(shell, [0.5, 3.1, 10.5], "#7d92ba", [-6.25, -0.02, 0]);
    this.box(shell, [13, 0.16, 0.56], "#dfe7f5", [0, 3.08, -5.25]);
    this.box(shell, [0.56, 0.16, 10.5], "#dfe7f5", [-6.25, 3.08, 0]);
    this.box(shell, [12, 0.22, 0.08], "#5b6f96", [0, 0, -4.97]);
    this.box(shell, [0.08, 0.22, 10], "#5b6f96", [-5.97, 0, 0]);

    const frame = "#fff6e6";
    this.box(shell, [2.9, 1.75, 0.12], frame, [0, 1.05, -5]);
    const pane = new Mesh(new PlaneGeometry(2.6, 1.45), this.glass);
    pane.position.set(0, 1.925, -4.92);
    shell.add(pane);
    this.box(shell, [0.1, 1.5, 0.1], frame, [0, 1.18, -4.92]);
    this.box(shell, [2.6, 0.1, 0.1], frame, [0, 1.88, -4.92]);

    const dial = new Mesh(
      new CylinderGeometry(0.52, 0.52, 0.1, 24),
      this.paint("#ffffff"),
    );
    dial.rotation.x = Math.PI / 2;
    dial.position.set(4.6, 2.2, -4.95);
    const rim = new Mesh(
      new TorusGeometry(0.52, 0.07, 8, 24),
      this.paint("#f4776b"),
    );
    rim.position.set(4.6, 2.2, -4.9);
    shell.add(dial, rim);
    for (const [length, width] of [
      [0.26, 0.07],
      [0.4, 0.045],
    ] as const) {
      const hand = new Group();
      hand.position.set(4.6, 2.2, -4.86);
      this.box(hand, [width, length, 0.04], INK, [0, 0, 0]);
      shell.add(hand);
      this.hands.push(hand);
    }

    const ground = new Mesh(
      new PlaneGeometry(80, 80),
      new ShadowMaterial({ opacity: 0.22 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.64;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private buildShelf(x: number, z: number) {
    const shelf = this.group(x, z);
    const books = [
      "#f4776b",
      "#5fb8c6",
      "#ffcf56",
      "#ffffff",
      "#6fc47b",
      "#9a86d6",
    ];
    this.box(shelf, [1.85, 2, 0.5], "#8a5233", [0, 0, 0]);
    for (let row = 0; row < 3; row++) {
      const y = 0.12 + row * 0.62;
      this.box(shelf, [1.7, 0.5, 0.1], "#5a3320", [0, y, 0.22]);
      for (let i = 0; i < 8; i++) {
        if ((i * 7 + row * 3) % 9 === 0) continue;
        const height = 0.3 + ((i * 5 + row) % 4) * 0.045;
        const color = books[(i * 5 + row * 2) % books.length]!;
        this.box(shelf, [0.17, height, 0.18], color, [
          -0.72 + i * 0.205,
          y + 0.01,
          0.25,
        ]);
      }
    }
  }

  private buildPlant(x: number, z: number) {
    const plant = this.group(x, z);
    plant.scale.setScalar(0.95);
    this.box(plant, [0.5, 0.42, 0.5], "#e58a4b", [0, 0, 0]);
    this.box(plant, [0.56, 0.1, 0.56], "#f5a869", [0, 0.38, 0]);
    this.box(plant, [0.72, 0.5, 0.72], "#3f9a62", [0, 0.5, 0]);
    this.box(plant, [0.95, 0.32, 0.55], "#55b577", [0, 0.62, 0]);
    this.box(plant, [0.55, 0.32, 0.95], "#55b577", [0, 0.68, 0]);
    this.box(plant, [0.42, 0.25, 0.42], "#7dd08f", [0, 1, 0]);
  }

  private buildSofa(x: number, z: number) {
    const sofa = this.group(x, z, Math.PI / 2);
    this.box(sofa, [2.3, 0.34, 0.95], "#e0607a", [0, 0.14, 0]);
    this.box(sofa, [2.3, 0.62, 0.28], "#ef8496", [0, 0.4, -0.34]);
    for (const side of [-1, 1]) {
      this.box(sofa, [0.26, 0.36, 0.95], "#c94a66", [side * 1.1, 0.4, 0]);
      this.box(sofa, [0.9, 0.14, 0.6], "#f7a9b4", [side * 0.48, 0.47, 0.12]);
      this.box(sofa, [0.1, 0.14, 0.7], INK, [side, 0, 0]);
    }
  }

  private buildDesk(x: number, z: number) {
    const desk = this.group(x, z);
    this.box(desk, [1.9, 0.12, 0.9], "#d98f4e", [0, 0.7, 0]);
    for (const side of [-0.85, 0.85])
      this.box(desk, [0.12, 0.7, 0.8], "#8a5233", [side, 0, 0]);
    this.box(desk, [0.9, 0.58, 0.08], INK, [0, 0.98, -0.2]);
    this.box(desk, [0.78, 0.46, 0.02], "#14202e", [0, 1.04, -0.15], "#27466b");
    this.box(desk, [0.12, 0.2, 0.1], INK, [0, 0.8, -0.2]);
    const code = [
      [0.4, "#ffcf56"],
      [0.55, "#7ee0c0"],
      [0.3, "#f4776b"],
      [0.46, "#ffffff"],
    ] as const;
    code.forEach(([width, color], line) =>
      this.box(
        desk,
        [width, 0.045, 0.02],
        color,
        [-0.32 + width / 2, 1.4 - line * 0.1, -0.13],
        color,
      ),
    );
    this.box(desk, [0.6, 0.04, 0.22], "#ffffff", [-0.05, 0.82, 0.2]);
    this.box(desk, [0.16, 0.18, 0.16], "#f4776b", [0.7, 0.82, 0.1]);
  }

  private buildTable() {
    const table = this.group(TABLE.x, TABLE.z);
    for (const [radius, height, color, y] of [
      [0.98, 0.14, "#b06a3a", 0.66],
      [0.91, 0.1, "#e6a869", 0.72],
      [0.16, 0.62, "#8a5233", 0.31],
      [0.5, 0.08, "#8a5233", 0.04],
    ] as const) {
      const disc = new Mesh(
        new CylinderGeometry(radius, radius, height, 12),
        this.paint(color),
      );
      disc.position.y = y;
      disc.castShadow = disc.receiveShadow = true;
      table.add(disc);
    }
    for (const at of [-0.14, 0.14]) {
      this.box(table, [0.03, 0.03, 0.84], INK, [at, 0.77, 0]);
      this.box(table, [0.84, 0.03, 0.03], INK, [0, 0.77, at]);
    }
    table.add(this.marks);
  }

  private buildLamp(x: number, z: number) {
    const lamp = this.group(x, z);
    this.box(lamp, [0.55, 0.08, 0.55], INK, [0, 0, 0]);
    this.box(lamp, [0.09, 1.6, 0.09], INK, [0, 0, 0]);
    const top = this.box(lamp, [0.8, 0.5, 0.8], "#ffcf56", [0, 1.5, 0]);
    top.material = this.shade;
    top.castShadow = false;
    const light = new PointLight("#ffb35c", 0, 11, 1.6);
    light.position.set(x < 0 ? 0.6 : -0.6, 2.2, 0);
    lamp.add(light);
    this.lamps.push(light);
  }

  /**
   * Gives a flat sprite depth: one box per sprite pixel, the front picture facing
   * forward and the back picture behind it. The sprite's outline is dropped,
   * because real edges replace it.
   */
  private async solid(name: string, flat: boolean): Promise<Group> {
    const image = new Image();
    image.src = `/assets/${name}.png`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    // The art is drawn at half size, so every second pixel is enough.
    const width = 16;
    const height = flat ? 16 : 24;
    type Rgb = [number, number, number];
    const isInk = (c: Rgb | null) =>
      !!c && c[0] < 45 && c[1] < 55 && c[2] < 70 && c[2] > c[0] + 12;

    const read = (left: number, top: number) => {
      const at = (x: number, y: number): Rgb | null => {
        if (x < 0 || y < 0 || x >= width || y >= height) return null;
        const i = ((top + y * 2) * image.width + left + x * 2) * 4;
        return data[i + 3]! < 128
          ? null
          : [data[i]!, data[i + 1]!, data[i + 2]!];
      };
      const pixels: { x: number; y: number; color: Rgb }[] = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let color = at(x, y);
          if (!color) continue;
          if (isInk(color)) {
            const edge =
              !at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1);
            if (edge && y < height - 2) continue;
            // The line between head and body takes the color below it.
            if (!flat && y > 10)
              color =
                [1, 2, 3]
                  .map((by) => at(x, y + by))
                  .find((c) => c && !isInk(c)) ?? color;
          }
          pixels.push({ x, y, color });
        }
      }
      return pixels;
    };
    const front = flat ? read(0, 0) : read(32, 0);
    const back = flat ? front : read(32, 144);

    const mesh = new InstancedMesh(
      this.cube,
      new MeshLambertMaterial(),
      front.length + back.length,
    );
    const matrix = new Matrix4();
    const unit = 1 / 16;
    let index = 0;
    for (const [pixels, side] of [
      [front, 1],
      [back, -1],
    ] as const) {
      for (const { x, y, color } of pixels) {
        const depth = ((flat ? 8 : y < 12 ? 10 : 6) * unit) / 2;
        matrix
          .makeScale(unit, unit, depth)
          .setPosition(
            side * (x - 7.5) * unit,
            (height - y - 0.5) * unit,
            (side * depth) / 2,
          );
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index++, new Color(`rgb(${color.join()})`));
      }
    }
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const group = new Group();
    group.add(mesh);
    this.scene.add(group);
    return group;
  }

  // Changing

  resize(width: number, height: number) {
    this.size = { width, height };
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Keep the room clear of the words: right of them, or above them on a phone.
    const narrow = this.narrow;
    this.camera.setViewOffset(
      width,
      height,
      narrow ? 0 : -width * 0.19,
      narrow ? height * 0.13 : 0,
      width,
      height,
    );
  }
  private get narrow() {
    return this.size.width < 820;
  }

  dress(you: Avatar, pet: Pet) {
    this.you = you;
    this.pet = pet;
    for (const [name, group] of this.pets) group.visible = name === pet;
  }

  /** Whoever you play as swaps parts with Pip, so there is never a double. */
  avatarOf(role: Role): Avatar {
    return AVATARS.filter((name) => name !== this.you)[ROLES.indexOf(role)]!;
  }

  setBoard(board: Mark[]) {
    for (const mesh of [...this.marks.children]) {
      this.marks.remove(mesh);
      if (mesh instanceof Mesh && mesh.geometry !== this.cube)
        mesh.geometry.dispose();
    }
    board.forEach((mark, cell) => {
      const x = ((cell % 3) - 1) * 0.28;
      const z = (Math.floor(cell / 3) - 1) * 0.28;
      if (mark === "X") {
        for (const turn of [Math.PI / 4, -Math.PI / 4])
          this.box(this.marks, [0.24, 0.05, 0.055], "#e0455a", [
            x,
            0.78,
            z,
          ]).rotation.y = turn;
      } else if (mark === "O") {
        const ring = new Mesh(
          new TorusGeometry(0.08, 0.027, 6, 14),
          this.paint("#2f7fa0"),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, 0.8, z);
        this.marks.add(ring);
      }
    });
  }

  // Walking

  get position(): Point {
    return this.tile;
  }
  private grid() {
    const scene = clamp(this.current, 0, SCENES - 1);
    return new Grid(ROOM.width, ROOM.height, [
      ...FURNITURE,
      ...ROLES.map((role) => ({
        ...SPOTS[role][scene]!,
        width: 1,
        height: 1,
      })),
    ]);
  }

  /** Walks to a tile, or beside it when something is there. Returns whether it can. */
  walkTo(target: Point): boolean {
    const grid = this.grid();
    const goals = grid.free(target)
      ? [target]
      : BESIDE.map((by) => ({ x: target.x + by.x, y: target.y + by.y }));
    const path = goals
      .map((goal) => grid.path(this.tile, goal))
      .filter((steps) => steps.length)
      .sort((a, b) => a.length - b.length)[0];
    if (!path) return false;
    this.restTurn = null;
    this.walk = path;
    return true;
  }
  /** Keeps walking one way until called with null. */
  hold(direction: Direction | null) {
    this.held = direction;
    if (direction) {
      this.walk = [];
      this.restTurn = null;
    }
  }

  private enter(scene: number) {
    const first = this.current < 0;
    this.current = scene;
    const spot = YOUR_SPOTS[scene]!;
    if (first || this.instant || !this.walkTo(spot)) {
      if (this.tile.x !== spot.x || this.tile.y !== spot.y) {
        this.last = this.grid().free({ x: spot.x - 1, y: spot.y })
          ? { x: spot.x - 1, y: spot.y }
          : { x: spot.x, y: spot.y + 1 };
        this.tile = { x: spot.x, y: spot.y };
      }
      this.walk = [];
      this.turn = spot.turn;
    }
    this.restTurn = spot.turn;
  }

  private advance(now: number) {
    if (now < this.stepAt) return;
    const grid = this.grid();
    const direction = this.held ?? this.walk.shift();
    if (!direction) return;
    const by = STEPS[direction];
    const next = { x: this.tile.x + by.x, y: this.tile.y + by.y };
    this.turn = Math.atan2(by.x, by.y);
    if (!grid.free(next)) {
      this.walk = [];
      return;
    }
    this.last = this.tile;
    this.tile = next;
    this.stepAt = now + STEP_MS;
  }

  // Drawing

  /** Draws one frame. Returns true while something is still moving by itself. */
  draw(
    progress: number,
    yaw: number,
    now: number,
    delta: number,
    instant: boolean,
  ): boolean {
    this.instant = instant;
    const scene = Math.round(progress);
    if (scene !== this.current) this.enter(scene);
    this.advance(instant ? Infinity : now);
    if (instant) while (this.walk.length) this.advance(Infinity);

    const moving = this.placeYou(now, delta, instant);
    this.placeOthers(progress);
    this.light(progress);
    this.aim(progress, yaw);
    this.renderer.render(this.scene, this.camera);
    return moving || !!this.held || this.walk.length > 0;
  }

  private placeYou(now: number, delta: number, instant: boolean): boolean {
    const figure = this.avatars.get(this.you)!;
    const pet = this.pets.get(this.pet)!;
    const ease = (shown: Vector3, tile: Point, beside: number) => {
      const x = atX(tile.x) - shown.x;
      const z = atZ(tile.y) - shown.z;
      const far = Math.hypot(x, z);
      const step = instant || far > 6 ? far : (delta / STEP_MS) * beside;
      if (far <= step || far < 0.001) shown.set(atX(tile.x), 0, atZ(tile.y));
      else shown.set(shown.x + (x / far) * step, 0, shown.z + (z / far) * step);
      return { far, turn: Math.atan2(x, z) };
    };
    const walk = ease(this.shown, this.tile, 1.02);
    const trot = ease(this.petShown, this.last, 1.02);
    const walking = walk.far > 0.01;
    const turn =
      !walking && !this.walk.length && !this.held && this.restTurn !== null
        ? this.restTurn
        : this.turn;
    this.turn = turn;
    figure.position.copy(this.shown);
    figure.position.y = walking ? Math.abs(Math.sin(now / 70)) * 0.1 : 0;
    const left = Math.abs(nearestTurn(0, turn - figure.rotation.y, 1));
    figure.rotation.y = instant
      ? turn
      : nearestTurn(figure.rotation.y, turn, Math.min(1, delta / 70));
    pet.position.copy(this.petShown);
    pet.position.y = trot.far > 0.01 ? Math.abs(Math.sin(now / 50)) * 0.08 : 0;
    if (trot.far > 0.01) pet.rotation.y = trot.turn;
    this.ring.position.set(this.shown.x, 0.06, this.shown.z);
    return walking || trot.far > 0.01 || (!instant && left > 0.02);
  }

  /** Other people walk as the page scrolls, so scrolling back rewinds them. */
  private placeOthers(progress: number) {
    const scene = clamp(Math.floor(progress), 0, SCENES - 2);
    const through = progress - scene;
    ROLES.forEach((role, index) => {
      const figure = this.avatars.get(this.avatarOf(role))!;
      const from = SPOTS[role][scene]!;
      const to = SPOTS[role][scene + 1]!;
      const k = smooth(
        clamp((through - 0.08 - (index % 4) * 0.04) / 0.72, 0, 1),
      );
      const far = Math.hypot(to.x - from.x, to.y - from.y);
      const walking = far > 0 && k > 0.02 && k < 0.98;
      const ahead = Math.atan2(to.x - from.x, to.y - from.y);
      figure.position.set(
        atX(mix(from.x, to.x, k)),
        walking ? Math.abs(Math.sin(k * far * 3.2)) * 0.11 : 0,
        atZ(mix(from.y, to.y, k)),
      );
      figure.rotation.y = far
        ? nearestTurn(
            nearestTurn(from.turn, ahead, clamp(k / 0.12, 0, 1)),
            to.turn,
            clamp((k - 0.88) / 0.12, 0, 1),
          )
        : nearestTurn(from.turn, to.turn, k);
    });
  }

  private light(progress: number) {
    const look = lookAt(progress);
    const dark = isDark(look.ground);
    this.sky.intensity = look.ambient * 2.6;
    this.sky.color.set(dark ? "#9aa4ff" : "#ffffff");
    this.sun.intensity = look.sunlight * 2.9;
    this.sun.color.set(look.sun);
    const flat = Math.cos(look.elevation) * 22;
    this.sun.position.set(
      Math.sin(look.azimuth) * flat,
      Math.sin(look.elevation) * 22,
      Math.cos(look.azimuth) * flat,
    );
    for (const lamp of this.lamps) lamp.intensity = look.lamps * 9;
    this.shade.emissiveIntensity = look.lamps * 0.9;
    this.glass.color.set(blend(look.ground, "#ffffff", dark ? 0.1 : 0.55));
    // Your earshot matters in the evening scene, so it is drawn there.
    this.ring.material.color.set("#ffe29a");
    this.ring.material.opacity =
      Math.max(0, 1 - Math.abs(progress - 3) * 3) * 0.9;
    this.ring.visible = this.ring.material.opacity > 0;
    this.hands[0]!.rotation.z = (-look.hour / 12) * Math.PI * 2;
    this.hands[1]!.rotation.z = -look.hour * Math.PI * 2;
  }

  private aim(progress: number, yaw: number) {
    const look = lookAt(progress);
    const { aspect } = this.camera;
    const away =
      look.away *
      (this.narrow
        ? clamp(0.72 / aspect, 1, 1.75)
        : clamp(1.75 / aspect, 1, 1.6));
    const around = look.around + yaw;
    const [x, y, z] = look.target;
    const flat = Math.cos(look.above) * away;
    this.camera.position.set(
      x + Math.sin(around) * flat,
      y + Math.sin(look.above) * away,
      z + Math.cos(around) * flat,
    );
    this.camera.lookAt(x, y, z);
    this.camera.updateMatrixWorld();
  }

  // Between the scene and the screen

  /** Where a person's head is on the screen. */
  headOf(who: Role | "you"): Point {
    const figure = this.avatars.get(
      who === "you" ? this.you : this.avatarOf(who),
    )!;
    const at = figure.position.clone();
    at.y += 1.6;
    at.project(this.camera);
    return {
      x: ((at.x + 1) / 2) * this.size.width,
      y: ((1 - at.y) / 2) * this.size.height,
    };
  }

  /** The floor tile under a point on the screen. */
  tileAt({ x, y }: Point): Point | null {
    const ray = new Raycaster();
    ray.setFromCamera(
      new Vector2(
        (x / this.size.width) * 2 - 1,
        1 - (y / this.size.height) * 2,
      ),
      this.camera,
    );
    const hit = ray.ray.intersectPlane(
      new Plane(new Vector3(0, 1, 0), 0),
      new Vector3(),
    );
    if (!hit) return null;
    const tile = {
      x: Math.floor(hit.x + ROOM.width / 2),
      y: Math.floor(hit.z + ROOM.height / 2),
    };
    const inside =
      tile.x >= 0 && tile.y >= 0 && tile.x < ROOM.width && tile.y < ROOM.height;
    return inside ? tile : null;
  }
}
