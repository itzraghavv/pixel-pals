"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Grid, STEPS, type Direction, type Point } from "@/lib/world/grid";

const WIDTH = 16;
const HEIGHT = 8;
const STEP_MS = 160;
type Item = Point & {
  name: string;
  width: number;
  height: number;
  flat?: boolean;
};
const one = (name: string, x: number, y: number, flat = false): Item => ({
  name,
  x,
  y,
  width: 1,
  height: 1,
  flat,
});
const wide = (name: string, x: number, y: number): Item => ({
  name,
  x,
  y,
  width: 2,
  height: 1,
});

const ITEMS: Item[] = [
  { name: "rug", x: 6, y: 3, width: 4, height: 3, flat: true },
  ...Array.from({ length: WIDTH }, (_, x) => one("wall", x, 0)),
  wide("bookshelf", 1, 1),
  wide("bookshelf", 3, 1),
  one("lamp", 5, 1),
  wide("desk", 12, 2),
  one("plant", 15, 1),
  wide("sofa", 7, 2),
  { name: "table", x: 1, y: 5, width: 2, height: 2 },
  one("plant", 0, 7),
  one("lamp", 15, 7),
];
const PALS = [
  {
    name: "juno",
    x: 9,
    y: 4,
    dir: "left",
    says: "Hi! You are close enough to talk. Try walking over to the others.",
  },
  {
    name: "moss",
    x: 13,
    y: 3,
    dir: "down",
    says: "I built this room. You can make one too, with your own furniture and private areas.",
  },
  {
    name: "wren",
    x: 3,
    y: 5,
    dir: "right",
    says: "I came in through an invite link. Send one and your friends walk right in.",
  },
] as const;
const ROW: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };
const KEYS: Record<string, Direction> = {
  ArrowUp: "up",
  KeyW: "up",
  ArrowDown: "down",
  KeyS: "down",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
};
const grid = new Grid(WIDTH, HEIGHT, [
  ...ITEMS.filter((item) => !item.flat),
  ...PALS.map(({ x, y }) => ({ x, y, width: 1, height: 1 })),
]);
const tiles = (n: number) => `calc(var(--t) * ${n})`;

/** A playable room with the same movement as a real space, but no account or server. */
export function DemoRoom() {
  const [self, setSelf] = useState({
    x: 7,
    y: 4,
    dir: "right" as Direction,
    frame: 1,
  });
  const position = useRef<Point>(self);
  const held = useRef<Direction | null>(null);
  const walk = useRef<Direction[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const tick = () => {
    const dir = held.current ?? walk.current.shift();
    if (!dir) {
      timer.current = undefined;
      setSelf((now) => ({ ...now, frame: 1 }));
      return;
    }
    const next = {
      x: position.current.x + STEPS[dir].x,
      y: position.current.y + STEPS[dir].y,
    };
    if (grid.free(next)) position.current = next;
    const { x, y } = position.current;
    setSelf((now) => ({ x, y, dir, frame: now.frame === 0 ? 2 : 0 }));
    timer.current = setTimeout(tick, STEP_MS);
  };
  const go = () => {
    if (!timer.current) tick();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const dir = KEYS[event.code];
    if (!dir || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    walk.current = [];
    held.current = dir;
    go();
  };
  const release = () => {
    held.current = null;
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const tile = box.width / WIDTH;
    const target = {
      x: Math.floor((event.clientX - box.left) / tile),
      y: Math.floor((event.clientY - box.top) / tile),
    };
    // Clicking a person walks to a free tile beside them.
    const goals = grid.free(target)
      ? [target]
      : Object.values(STEPS).map((step) => ({
          x: target.x + step.x,
          y: target.y + step.y,
        }));
    const paths = goals
      .map((goal) => grid.path(position.current, goal))
      .filter((path) => path.length);
    walk.current = paths.sort((a, b) => a.length - b.length)[0] ?? [];
    go();
  };

  const pal = PALS.find(
    (p) => Math.max(Math.abs(p.x - self.x), Math.abs(p.y - self.y)) <= 2,
  );
  return (
    <div className="@container">
      <div
        role="application"
        aria-label="Demo room. Use the arrow keys or WASD to walk, or click a tile."
        tabIndex={0}
        onKeyDown={onKeyDown}
        onKeyUp={release}
        onBlur={release}
        onPointerUp={onPointerUp}
        className="pixel-edge relative cursor-pointer bg-[conic-gradient(#e9d3ae_25%,#e2c99f_0_50%,#e9d3ae_0_75%,#e2c99f_0)] [--t:calc(100cqw/16)]"
        style={{
          height: tiles(HEIGHT),
          backgroundSize: `${tiles(2)} ${tiles(2)}`,
        }}
      >
        {ITEMS.map((item, index) => (
          // eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled
          <img
            key={index}
            src={`/assets/elements/${item.name}.png`}
            alt=""
            draggable={false}
            className="absolute max-w-none"
            style={{
              left: tiles(item.x),
              top: tiles(item.y),
              width: tiles(item.width),
              height: tiles(item.height),
              zIndex: item.flat ? 0 : item.y + item.height,
            }}
          />
        ))}
        {PALS.map((p) => (
          <Sprite
            key={p.name}
            name={p.name}
            x={p.x}
            y={p.y}
            dir={p.dir}
            frame={1}
          />
        ))}
        <Sprite name="pip" {...self} moving />
        <div aria-live="polite">
          {pal && (
            <p
              key={pal.name}
              className="pixel-edge pointer-events-none absolute z-50 w-[min(16rem,46cqw)] bg-white p-2 text-sm leading-snug sm:p-3 sm:text-base"
              style={
                pal.x > WIDTH / 2
                  ? {
                      right: tiles(WIDTH - pal.x - 1),
                      bottom: tiles(HEIGHT - pal.y + 0.8),
                    }
                  : { left: tiles(pal.x), bottom: tiles(HEIGHT - pal.y + 0.8) }
              }
            >
              {pal.says}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

type SpriteProps = Point & {
  name: string;
  dir: Direction;
  frame: number;
  moving?: boolean;
};

function Sprite({ name, x, y, dir, frame, moving }: SpriteProps) {
  return (
    <span
      aria-hidden
      className={`absolute [image-rendering:pixelated] ${moving ? "transition-[left,top] duration-160 ease-linear" : ""}`}
      style={{
        left: tiles(x),
        top: tiles(y - 0.5),
        width: tiles(1),
        height: tiles(1.5),
        zIndex: y + 1,
        backgroundImage: `url(/assets/avatars/${name}.png)`,
        backgroundSize: "300% 400%",
        backgroundPosition: `${frame * 50}% ${(ROW[dir] * 100) / 3}%`,
      }}
    />
  );
}
