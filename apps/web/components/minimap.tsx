"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { Space } from "@/lib/api/client";
import { floorColors } from "@/lib/floor";
import { parseDimensions, type Footprint } from "@/lib/world/grid";
import { overlaps } from "@/lib/world/labels";
import { fitMinimap, minimapTile } from "@/lib/world/minimap";
import type { RoomState, WorldSession } from "@/lib/world/session";
import { Button } from "./ui";

const BOX = { width: 176, height: 132 };
const HIDDEN_KEY = "pixel-pals:minimap-hidden";

/** An overview of the whole space. Clicking it walks there. */
export function Minimap({
  session,
  view,
  selfBox,
}: {
  session: WorldSession;
  /** The part of the map on screen, in tiles, once the world is drawn. */
  view: () => Footprint | null;
  /** Your avatar and name on screen, in CSS pixels of the page. */
  selfBox: () => Footprint | null;
}) {
  const [open, setOpen] = useState(() => !readHidden());
  const toggle = () => {
    writeHidden(open);
    setOpen(!open);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        !isShortcut(event) ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest(
            "input, textarea, select, [contenteditable], dialog",
          ))
      )
        return;
      setOpen((wasOpen) => {
        writeHidden(wasOpen);
        return !wasOpen;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    // The empty strip beside the button must not block clicks on the world.
    // On a short stage the picture goes beside the button, clear of the reactions below.
    <div
      data-open={open || undefined}
      className="peer/map pointer-events-none absolute top-3 right-3 flex flex-col items-end gap-2 [@container(max-height:20rem)]:flex-row-reverse [@container(max-height:20rem)]:items-start"
    >
      <Button
        aria-pressed={open}
        aria-keyshortcuts="M"
        className="pointer-events-auto"
        onClick={toggle}
      >
        Map
      </Button>
      {open && <Picture session={session} view={view} selfBox={selfBox} />}
    </div>
  );
}

/** The key labelled M, or the one in its place on layouts without Latin letters. */
function isShortcut({ key, code }: KeyboardEvent): boolean {
  return (
    key === "m" || key === "M" || (code === "KeyM" && /^\P{ASCII}$/u.test(key))
  );
}

function Picture({
  session,
  view,
  selfBox,
}: {
  session: WorldSession;
  view: () => Footprint | null;
  selfBox: () => Footprint | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Follow layout edits so the picture changes shape with the space.
  const [space, setSpace] = useState(session.space);
  useEffect(() => session.events.on("layout", setSpace), [session]);
  const selfId = useStore(session.store, (state) => state.selfId);
  const map = parseDimensions(space.dimensions);
  const size = fitMinimap(map, BOX);

  useEffect(() => {
    const target = canvas.current;
    const context = target?.getContext("2d");
    if (!target || !context) return;
    const ratio = window.devicePixelRatio;
    target.width = Math.round(size.width * ratio);
    target.height = Math.round(size.height * ratio);
    const scale = {
      x: target.width / map.width,
      y: target.height / map.height,
    };
    // The room itself only changes with the layout, so it is drawn once.
    const background = drawRoom(space, target.width, target.height, scale);
    let drawn: unknown[] = [];
    let frame = 0;
    const paint = () => {
      frame = requestAnimationFrame(paint);
      // Fade while it would hide you, which happens near the edges of the map.
      const self = selfBox();
      target.toggleAttribute(
        "data-faded",
        !!self && overlaps(self, target.getBoundingClientRect()),
      );
      const { players, nearby, selfId } = session.store.getState();
      const seen = view();
      const next = [players, nearby, selfId, seen?.x, seen?.y, seen?.width];
      next.push(seen?.height);
      if (next.every((value, i) => value === drawn[i])) return;
      drawn = next;
      context.drawImage(background, 0, 0);
      if (seen) {
        context.strokeStyle = "#1d2b3a";
        context.lineWidth = ratio;
        context.strokeRect(
          seen.x * scale.x,
          seen.y * scale.y,
          seen.width * scale.x,
          seen.height * scale.y,
        );
      }
      drawPeople(context, { players, nearby, selfId }, scale, ratio);
    };
    paint();
    return () => cancelAnimationFrame(frame);
    // map and size both follow from space.
  }, [
    session,
    space,
    view,
    selfBox,
    map.width,
    map.height,
    size.width,
    size.height,
  ]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label="Minimap. Click to walk there."
      data-self={selfId ?? undefined}
      style={{ width: size.width }}
      className="pixel-edge pointer-events-auto m-[3px] h-auto max-w-32 cursor-pointer touch-none transition-opacity data-faded:opacity-25 md:max-w-none"
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        session.walkTo(
          minimapTile(
            { x: event.clientX - box.left, y: event.clientY - box.top },
            box,
            map,
          ),
        );
      }}
    />
  );
}

type Scale = { x: number; y: number };

function drawRoom(
  space: Space,
  width: number,
  height: number,
  scale: Scale,
): HTMLCanvasElement {
  const room = document.createElement("canvas");
  room.width = width;
  room.height = height;
  const context = room.getContext("2d");
  if (!context) return room;
  const [floor] = floorColors(space.elements.map((item) => item.element));
  context.fillStyle = `#${floor.toString(16).padStart(6, "0")}`;
  context.fillRect(0, 0, width, height);
  const fill = ({ x, y, width, height }: Footprint) =>
    context.fillRect(
      x * scale.x,
      y * scale.y,
      // Keep furniture visible on very large maps.
      Math.max(1, width * scale.x),
      Math.max(1, height * scale.y),
    );
  for (const { x, y, element } of space.elements) {
    context.fillStyle = element.static ? "#4a5b6e" : "#ffffff80";
    fill({ x, y, width: element.width, height: element.height });
  }
  context.fillStyle = "#8a6fc073";
  for (const { x, y } of space.areas) fill({ x, y, width: 1, height: 1 });
  return room;
}

/** Others are white, or yellow when nearby. You are red, larger and on top. */
function drawPeople(
  context: CanvasRenderingContext2D,
  { players, nearby, selfId }: Pick<RoomState, "players" | "nearby" | "selfId">,
  scale: Scale,
  ratio: number,
): void {
  const everyone = Object.values(players).sort(
    (a, b) => Number(a.userId === selfId) - Number(b.userId === selfId),
  );
  context.strokeStyle = "#1d2b3a";
  context.lineWidth = ratio;
  for (const { userId, x, y } of everyone) {
    const isSelf = userId === selfId;
    context.fillStyle = isSelf
      ? "#f4776b"
      : nearby.includes(userId)
        ? "#ffcf56"
        : "#ffffff";
    context.beginPath();
    context.arc(
      (x + 0.5) * scale.x,
      (y + 0.5) * scale.y,
      (isSelf ? 4 : 3) * ratio,
      0,
      Math.PI * 2,
    );
    context.fill();
    context.stroke();
  }
}

// Storage can be blocked, and then the choice simply lasts for this visit.
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function writeHidden(hidden: boolean): void {
  try {
    if (hidden) localStorage.setItem(HIDDEN_KEY, "1");
    else localStorage.removeItem(HIDDEN_KEY);
  } catch {}
}
