"use client";

import "@fontsource/tilt-warp/latin-400.css";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  AVATARS,
  LINES,
  LOOKS,
  PETS,
  SPOTS,
  clamp,
  clockText,
  inEarshot,
  isDark,
  lookAt,
  mix,
  progressOf,
  type Avatar,
  type Pet,
} from "@/lib/home/day";
import type { DayRoom } from "@/lib/home/room";
import { EMPTY, outcomeOf, play } from "@/lib/home/tictactoe";
import type { Direction } from "@/lib/world/grid";
import styles from "./day-home.module.css";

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
const SCENE_IDS = ["morning", "noon", "evening", "night", "next-day"];
const HOURS = ["8:00", "12:00", "17:30", "22:00", "Next day"];
const RESULT = {
  X: "You win. Play again?",
  O: "You lost that one. Play again?",
  draw: "A draw. Play again?",
};
/** A drag shorter than this is a click. */
const CLICK_PX = 6;

/** The home page: one 3D room that goes from morning to the next morning as you scroll. */
export function DayHome() {
  const home = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLCanvasElement>(null);
  const room = useRef<DayRoom>(null);
  const bubbles = useRef<(HTMLParagraphElement | null)[]>([]);
  const view = useRef({ progress: 0, yaw: 0, wantYaw: 0, frame: 0, at: 0 });
  const drag = useRef<{ x: number; y: number; yaw: number } | null>(null);

  const [state, setState] = useState<"loading" | "ready" | "flat">("loading");
  const [scene, setScene] = useState(0);
  const [heard, setHeard] = useState("");
  const [you, setYou] = useState<Avatar>("pip");
  const [pet, setPet] = useState<Pet>("ember");
  const [board, setBoard] = useState(EMPTY);

  const draw = useCallback((now: number) => {
    const v = view.current;
    v.frame = 0;
    const root = home.current;
    if (!root) return;
    const delta = Math.min(50, now - v.at);
    v.at = now;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = progressOf(
      [...root.querySelectorAll("section")].map(
        (section) => section.getBoundingClientRect().top,
      ),
      innerHeight,
    );
    // Ease towards the scroll position at the same speed on every screen.
    const ease = (from: number, to: number, ms: number) =>
      still || Math.abs(to - from) < 0.0015
        ? to
        : mix(from, to, 1 - Math.exp(-delta / ms));
    v.progress = ease(v.progress, target, 110);
    v.yaw = ease(v.yaw, v.wantYaw, 80);

    const look = lookAt(v.progress);
    const dark = isDark(look.ground);
    root.style.setProperty("--ground", look.ground);
    root.style.setProperty("--text", dark ? "#ffffff" : "#1a2033");
    root.toggleAttribute("data-dark", dark);
    clock.current!.textContent = clockText(look.hour);
    setScene(Math.round(v.progress));

    const live = room.current;
    let moving = false;
    if (live) {
      moving = live.draw(v.progress, v.yaw, now, delta, still);
      let words = "";
      LINES.forEach((line, i) => {
        const bubble = bubbles.current[i];
        if (!bubble) return;
        const on = Math.abs(v.progress - line.scene) < 0.12;
        bubble.hidden = !on;
        if (!on) return;
        const near = inEarshot(live.position, SPOTS[line.role][line.scene]!);
        bubble.textContent = near ? line.text : "…";
        bubble.toggleAttribute("data-far", !near);
        if (near) words ||= line.text;
        const head = live.headOf(line.role);
        const x = clamp(head.x, 8, innerWidth - bubble.offsetWidth - 8);
        const y = Math.max(76, head.y - bubble.offsetHeight);
        bubble.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      });
      setHeard(words);
    }
    if (moving || v.progress !== target || v.yaw !== v.wantYaw)
      v.frame = requestAnimationFrame(draw);
  }, []);

  const redraw = useCallback(() => {
    const v = view.current;
    if (v.frame) return;
    // After a pause the last frame is old, so measure from now.
    v.at = performance.now();
    v.frame = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    const v = view.current;
    let gone = false;
    const resize = () => {
      room.current?.resize(innerWidth, innerHeight);
      redraw();
    };
    // three.js is large, so the words show first and the room follows.
    import("@/lib/home/room")
      .then(({ DayRoom }) => DayRoom.create(stage.current!))
      .then((made) => {
        if (gone) return made.dispose();
        room.current = made;
        made.dress("pip", "ember");
        setState("ready");
        resize();
      })
      .catch(() => {
        if (!gone) setState("flat");
      });
    addEventListener("scroll", redraw, { passive: true });
    addEventListener("resize", resize);
    redraw();
    return () => {
      gone = true;
      removeEventListener("scroll", redraw);
      removeEventListener("resize", resize);
      cancelAnimationFrame(v.frame);
      v.frame = 0;
      room.current?.dispose();
      room.current = null;
    };
  }, [redraw]);

  useEffect(() => {
    room.current?.dress(you, pet);
    room.current?.setBoard(board);
    redraw();
  }, [you, pet, board, state, redraw]);

  const onPointerDown = (event: PointerEvent) => {
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      yaw: view.current.wantYaw,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    const from = drag.current;
    if (!from || Math.abs(event.clientX - from.x) < CLICK_PX) return;
    // Further round than this and a wall would hide the room.
    view.current.wantYaw = clamp(
      from.yaw - (event.clientX - from.x) * 0.005,
      -0.62,
      0.75,
    );
    redraw();
  };
  const onPointerUp = (event: PointerEvent) => {
    const from = drag.current;
    drag.current = null;
    if (!from || !room.current) return;
    const { clientX: x, clientY: y } = event;
    if (Math.hypot(x - from.x, y - from.y) >= CLICK_PX) return;
    const tile = room.current.tileAt({ x, y });
    if (tile && room.current.walkTo(tile)) redraw();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const direction = KEYS[event.code];
    if (!direction || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    room.current?.hold(direction);
    redraw();
  };
  const release = () => room.current?.hold(null);

  const outcome = outcomeOf(board);
  return (
    <div ref={home} className={styles.home}>
      <div ref={clock} className={styles.clock} aria-hidden>
        {clockText(LOOKS[0]!.hour)}
      </div>
      {state === "flat" ? (
        // eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled
        <img
          className={styles.flat}
          src="/assets/maps/lounge.png"
          alt="A Pixel Pals room seen from above, with desks, a rug and a sofa"
        />
      ) : (
        <canvas
          ref={stage}
          className={styles.stage}
          data-ready={state === "ready" || undefined}
          role="application"
          tabIndex={0}
          aria-label="A 3D Pixel Pals room. Use the arrow keys or WASD to walk, click a tile to walk there, or drag to turn the room."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={onKeyDown}
          onKeyUp={release}
          onBlur={release}
        />
      )}
      <header className={styles.top}>
        <p className={styles.brand}>Pixel Pals</p>
        <Link href="/signin" className="underline underline-offset-4">
          Sign in
        </Link>
        <Link href="/signup" className={styles.button}>
          Create an account
        </Link>
      </header>
      <main>
        <Scene id="morning" title="Somebody is already up" first>
          <p>
            Pixel Pals is a small shared world for your team or your friends.
            Everyone has an avatar, and you talk to whoever is standing near
            you.
          </p>
          <p>
            Click a tile to walk there, drag to turn the room, and scroll to
            spend the day.
          </p>
        </Scene>
        <Scene id="noon" title="Two people, one file">
          <p>
            Stand at a desk and its editor opens. Everyone there types in the
            same code and sees each other&apos;s cursors. By the lamp, somebody
            has started a focus timer that anyone can join.
          </p>
        </Scene>
        <Scene id="evening" title="Work stops, games start">
          <p>
            Play tag around the furniture, join a quiz, or sit down here. You
            are X.
          </p>
          <div className={styles.game}>
            <div className={styles.board} role="group" aria-label="Tic-tac-toe">
              {board.map((mark, cell) => (
                <button
                  key={cell}
                  type="button"
                  data-mark={mark || undefined}
                  aria-label={`Square ${cell + 1}${mark && `, ${mark}`}`}
                  onClick={() => setBoard(outcome ? EMPTY : play(board, cell))}
                >
                  {mark}
                </button>
              ))}
            </div>
            <p role="status" className="max-w-[16ch] font-semibold">
              {outcome ? RESULT[outcome] : "Your move."}
            </p>
          </div>
        </Scene>
        <Scene id="night" title="Too far away to hear">
          <p>
            Nearby chat reaches three tiles and no further. Turn on a mic or
            camera and the same rule holds.
          </p>
          <p>Click the rug to walk over and join them.</p>
        </Scene>
        <Scene id="next-day" title="Your turn to open up">
          <p>
            Pick who you are and who follows you around. Then furnish a room and
            send the link.
          </p>
          <Picker
            label="Avatar"
            options={AVATARS}
            value={you}
            onPick={setYou}
          />
          <Picker label="Pal" options={PETS} value={pet} onPick={setPet} pet />
          <Link href="/signup" className={styles.button}>
            Create an account
          </Link>
        </Scene>
      </main>
      <nav className={styles.hours} aria-label="Time of day">
        {SCENE_IDS.map((id, i) => (
          <a key={id} href={`#${id}`} aria-current={scene === i || undefined}>
            {HOURS[i]}
          </a>
        ))}
      </nav>
      {LINES.map((line, i) => (
        <p
          key={line.text}
          ref={(element) => {
            bubbles.current[i] = element;
          }}
          className={styles.say}
          aria-hidden
          hidden
        />
      ))}
      <p className="sr-only" aria-live="polite">
        {heard}
      </p>
    </div>
  );
}

function Scene({
  id,
  title,
  first,
  children,
}: {
  id: string;
  title: string;
  first?: boolean;
  children: ReactNode;
}) {
  const Title = first ? "h1" : "h2";
  return (
    <section id={id} className={styles.scene}>
      <div className={styles.copy}>
        <Title>{title}</Title>
        {children}
      </div>
    </section>
  );
}

function Picker<T extends string>({
  label,
  options,
  value,
  onPick,
  pet,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onPick: (option: T) => void;
  pet?: boolean;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className={styles.cast}>
        {options.map((option) => (
          <label key={option}>
            <input
              type="radio"
              className="sr-only"
              name={label}
              value={option}
              checked={option === value}
              onChange={() => onPick(option)}
            />
            <span className="sr-only">
              {option[0]!.toUpperCase() + option.slice(1)}
            </span>
            <span
              aria-hidden
              className={styles.sprite}
              data-pet={pet || undefined}
              style={{
                backgroundImage: `url(/assets/${pet ? "pals" : "avatars"}/${option}.png)`,
              }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
