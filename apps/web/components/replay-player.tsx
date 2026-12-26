"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Space } from "@/lib/api/client";
import { floorColors } from "@/lib/floor";
import { HOST_ID } from "@/lib/links";
import { parseDimensions } from "@/lib/world/grid";
import {
  frameAt,
  lengthOf,
  spansOf,
  timeAt,
  type ReplayEvent,
} from "@/lib/world/replay";
import { AvatarImage } from "./avatar";
import { Button } from "./ui";

const SPEEDS = [1, 4, 16];
const FRAME_MS = 100;
const KEY_STEP_MS = 5000;
const TILE = 32;

const timeOfDay = (t: number) => new Date(t).toLocaleTimeString();

export function ReplayPlayer({
  space,
  events,
}: {
  space: Space;
  events: ReplayEvent[];
}) {
  const spans = useMemo(() => spansOf(events), [events]);
  const length = lengthOf(spans);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const running = playing && position < length;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(
      () => setPosition((now) => Math.min(length, now + FRAME_MS * speed)),
      FRAME_MS,
    );
    return () => clearInterval(id);
  }, [running, speed, length]);

  const time = timeAt(spans, position);
  const frame = frameAt(events, time);
  const { width, height } = parseDimensions(space.dimensions);
  const [light, dark] = floorColors(
    space.elements.map((item) => item.element),
  ).map((n) => `#${n.toString(16).padStart(6, "0")}`);
  return (
    <div className="grid gap-4">
      <Fit width={width * TILE} height={height * TILE}>
        <div
          role="img"
          aria-label={`${space.name} at ${timeOfDay(time)}`}
          className="relative"
          style={{
            width: width * TILE,
            height: height * TILE,
            backgroundImage: `conic-gradient(${light} 25%, ${dark} 0 50%, ${light} 0 75%, ${dark} 0)`,
            backgroundSize: `${TILE * 2}px ${TILE * 2}px`,
          }}
        >
          {space.elements.map(({ id, x, y, element }) => (
            // eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled
            <img
              key={id}
              crossOrigin="anonymous" // The map asks for the same picture this way.
              src={element.imageUrl}
              alt=""
              className="absolute max-w-none [image-rendering:pixelated]"
              style={{
                left: x * TILE,
                top: y * TILE,
                width: element.width * TILE,
                height: element.height * TILE,
                zIndex: element.static ? y + element.height : 0,
              }}
            />
          ))}
          {frame.people.map((person) => (
            <div
              key={person.userId}
              data-ghost={person.username}
              data-tile={`${person.x},${person.y}`}
              className="absolute transition-[left,top] duration-100 ease-linear"
              style={{
                left: person.x * TILE,
                top: (person.y - 0.5) * TILE,
                zIndex: person.y + 1,
              }}
            >
              <AvatarImage url={person.avatarUrl} size={TILE} />
              <span className="absolute bottom-full left-1/2 -translate-x-1/2 bg-ink px-1 text-xs whitespace-nowrap text-white">
                {person.username}
              </span>
            </div>
          ))}
        </div>
      </Fit>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          tone="primary"
          onClick={() => {
            if (position >= length) setPosition(0);
            setPlaying(!running);
          }}
        >
          {running ? "Pause" : "Play"}
        </Button>
        <label className="flex items-center gap-2">
          Speed
          <select
            value={speed}
            onChange={(event) => setSpeed(Number(event.target.value))}
            className="border-3 border-ink bg-white px-2 py-1"
          >
            {SPEEDS.map((each) => (
              <option key={each} value={each}>
                {each}×
              </option>
            ))}
          </select>
        </label>
        <input
          type="range"
          aria-label="Timeline"
          aria-valuetext={timeOfDay(time)}
          min={0}
          max={length}
          value={position}
          onChange={(event) => {
            setPlaying(false);
            setPosition(Number(event.target.value));
          }}
          onKeyDown={(event) => {
            const step = {
              ArrowLeft: -KEY_STEP_MS,
              ArrowDown: -KEY_STEP_MS,
              ArrowRight: KEY_STEP_MS,
              ArrowUp: KEY_STEP_MS,
            }[event.key];
            if (!step) return;
            event.preventDefault();
            setPlaying(false);
            setPosition((now) => Math.min(length, Math.max(0, now + step)));
          }}
          className="min-w-48 flex-1"
        />
        <output className="tabular-nums">{timeOfDay(time)}</output>
      </div>
      <section aria-label="Chat at this moment">
        <h2 className="text-2xl">Chat</h2>
        {frame.chat.length === 0 && (
          <p className="text-slate">Nothing said yet.</p>
        )}
        <ul className="max-h-48 overflow-y-auto">
          {frame.chat
            .slice()
            .reverse()
            .map((line) => (
              <li key={line.id} className="wrap-anywhere">
                <span className="text-slate">{timeOfDay(line.t)}</span>{" "}
                <strong>{line.username}</strong>
                {line.userId === HOST_ID && (
                  <span className="ml-1 bg-butter px-1.5 text-sm">AI</span>
                )}
                : {line.text}
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}

/** Shrinks the map until all of it is visible, so nobody is off screen. */
function Fit({
  width,
  height,
  children,
}: {
  width: number;
  height: number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () =>
      setScale(
        Math.min(
          1,
          element.clientWidth / width,
          (window.innerHeight * 0.55) / height,
        ),
      );
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width, height]);
  return (
    <div ref={box} className="min-w-0">
      <div className="pixel-edge mx-auto w-fit" style={{ zoom: scale }}>
        {children}
      </div>
    </div>
  );
}
