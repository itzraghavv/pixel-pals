import type { Footprint, Point } from "../world/grid";

/** The home page room, in tiles. The 3D scene and the walking rules share it. */
export const ROOM = { width: 12, height: 10 };
export const EARSHOT = 3;

export const FURNITURE: Footprint[] = [
  { x: 0, y: 0, width: 4, height: 1 }, // bookshelves
  { x: 5, y: 0, width: 2, height: 2 }, // desk, and the gap behind it
  { x: 8, y: 0, width: 2, height: 2 },
  { x: 11, y: 0, width: 1, height: 1 }, // plants
  { x: 0, y: 9, width: 1, height: 1 },
  { x: 11, y: 9, width: 1, height: 1 },
  { x: 0, y: 3, width: 1, height: 1 }, // lamps
  { x: 11, y: 4, width: 1, height: 1 },
  { x: 0, y: 4, width: 1, height: 3 }, // sofa
  { x: 8, y: 6, width: 2, height: 2 }, // tic-tac-toe table
];

export const AVATARS = ["pip", "juno", "moss", "wren", "otis", "fern"] as const;
export const PETS = ["ember", "pebble", "sprout"] as const;
export type Avatar = (typeof AVATARS)[number];
export type Pet = (typeof PETS)[number];

/** Everyone but you. Each has a tile and a facing (radians, 0 faces the viewer) per scene. */
export const ROLES = ["ana", "ben", "cy", "dee", "eli"] as const;
export type Role = (typeof ROLES)[number];
type Spot = Point & { turn: number };
const spot = (x: number, y: number, turn: number): Spot => ({ x, y, turn });

export const SPOTS: Record<Role, Spot[]> = {
  ana: [
    spot(7, 9, -2.4),
    spot(9, 2, 3.1),
    spot(6, 2, -0.6),
    spot(5, 4, -0.9),
    spot(1, 8, 0.7),
  ],
  ben: [
    spot(8, 2, 3.1),
    spot(8, 2, 2.8),
    spot(10, 2, -0.6),
    spot(2, 5, 1.4),
    spot(2, 8, 0.7),
  ],
  cy: [
    spot(6, 9, 2.4),
    spot(3, 8, 1.2),
    spot(3, 8, 2.2),
    spot(2, 6, 2.1),
    spot(3, 8, 0.7),
  ],
  dee: [
    spot(1, 2, 0.7),
    spot(1, 2, 0.6),
    spot(7, 7, 1.57),
    spot(3, 4, 0),
    spot(4, 8, 0.7),
  ],
  eli: [
    spot(2, 6, 0.9),
    spot(4, 8, -1.2),
    spot(3, 6, 1.1),
    spot(5, 6, -2.2),
    spot(5, 8, 0.7),
  ],
};
/** Where you walk to when a scene begins. After that you can walk anywhere. */
export const YOUR_SPOTS: Spot[] = [
  spot(4, 7, 0.6),
  spot(7, 3, 2.6),
  spot(10, 6, -1.57),
  spot(9, 5, -1.2),
  spot(6, 8, 0.7),
];

export const LINES: { role: Role; scene: number; text: string }[] = [
  { role: "eli", scene: 0, text: "Morning! Click a tile to walk." },
  { role: "ben", scene: 0, text: "Two minutes. I am nearly done." },
  { role: "ana", scene: 1, text: "I broke line 12. Sorry." },
  { role: "dee", scene: 1, text: "Nine minutes of focus left." },
  { role: "dee", scene: 2, text: "Your move." },
  { role: "eli", scene: 2, text: "You're it! Wait, no. I'm it." },
  { role: "ana", scene: 3, text: "So that is how I lost the turtle." },
  { role: "eli", scene: 4, text: "Come in, come in." },
];

export type Look = {
  hour: number;
  ground: string;
  sun: string;
  sunlight: number;
  ambient: number;
  lamps: number;
  /** Where the sun is: around the room, then up from the horizon. */
  azimuth: number;
  elevation: number;
  /** Where the camera is: around, up, and how far away. */
  around: number;
  above: number;
  away: number;
  target: [number, number, number];
};

const morning: Look = {
  hour: 8,
  ground: "#ffb9c0",
  sun: "#ffe0c2",
  sunlight: 0.75,
  ambient: 0.72,
  lamps: 0.25,
  azimuth: -0.9,
  elevation: 0.55,
  around: 0.72,
  above: 0.6,
  away: 27,
  target: [0, 0, 0],
};
/** One look per scene. Between two scenes everything is blended. */
export const LOOKS: Look[] = [
  morning,
  {
    hour: 12,
    ground: "#55c1f2",
    sun: "#ffffff",
    sunlight: 0.9,
    ambient: 0.62,
    lamps: 0,
    azimuth: 0.15,
    elevation: 1.15,
    around: 0.66,
    above: 0.56,
    away: 20,
    target: [1.6, 0.4, -1.2],
  },
  {
    hour: 17.5,
    ground: "#ff8a4a",
    sun: "#ffb067",
    sunlight: 1,
    ambient: 0.55,
    lamps: 0.35,
    azimuth: 1.15,
    elevation: 0.42,
    around: 0.62,
    above: 0.66,
    away: 18,
    target: [1.2, 0.4, 1.2],
  },
  {
    hour: 22,
    ground: "#252b78",
    sun: "#7f8cff",
    sunlight: 0.28,
    ambient: 0.26,
    lamps: 1,
    azimuth: 0.5,
    elevation: 0.9,
    around: 0.62,
    above: 0.62,
    away: 18,
    target: [0.1, 0.4, 0.4],
  },
  // The next morning.
  {
    ...morning,
    hour: 32,
    away: 26,
    above: 0.56,
    target: [-0.7, 0, 0.3],
  },
];
export const SCENES = LOOKS.length;

export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, k: number) => a * (1 - k) + b * k;
export const smooth = (k: number) => k * k * (3 - 2 * k);

const channels = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function blend(a: string, b: string, k: number): string {
  const to = channels(b);
  return `#${channels(a)
    .map((value, i) =>
      Math.round(mix(value, to[i]!, k))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
/** Whether white text reads better than ink on this color. */
export function isDark(hex: string): boolean {
  const [r = 0, g = 0, b = 0] = channels(hex);
  return r * 0.3 + g * 0.59 + b * 0.11 < 112;
}

/**
 * How far through the day the page is, from 0 to the last scene. It rests on a
 * whole number while a scene fills the screen and moves as the next one arrives.
 * `tops` are the scenes' distances from the top of the screen.
 */
export const progressOf = (tops: number[], screen: number) =>
  tops.slice(1).reduce((sum, top) => sum + 1 - clamp(top / screen, 0, 1), 0);

export function lookAt(progress: number): Look {
  const scene = clamp(Math.floor(progress), 0, SCENES - 2);
  const a = LOOKS[scene]!;
  const b = LOOKS[scene + 1]!;
  const k = smooth(clamp((progress - scene - 0.1) / 0.8, 0, 1));
  const number = (key: keyof Look) =>
    mix(a[key] as number, b[key] as number, k);
  return {
    hour: number("hour"),
    ground: blend(a.ground, b.ground, k),
    sun: blend(a.sun, b.sun, k),
    sunlight: number("sunlight"),
    ambient: number("ambient"),
    lamps: number("lamps"),
    azimuth: number("azimuth"),
    elevation: number("elevation"),
    around: number("around"),
    above: number("above"),
    away: number("away"),
    target: a.target.map((v, i) => mix(v, b.target[i]!, k)) as Look["target"],
  };
}

/** A 24-hour clock that moves in five minute steps. */
export function clockText(hour: number): string {
  const minutes = (Math.round(hour * 12) * 5) % 1440;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export const inEarshot = (a: Point, b: Point) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= EARSHOT;
