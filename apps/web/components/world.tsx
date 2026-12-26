"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { api, type Space } from "@/lib/api/client";
import { getToken } from "@/lib/session";
import type { Direction } from "@/lib/world/grid";
import type { ConnectionStatus, EndReason } from "@/lib/world/realtime";
import { WorldSession } from "@/lib/world/session";
import type { WorldScene } from "@/lib/scenes/world-scene";
import { CallDock } from "./call-dock";
import { ChatPanel } from "./chat-panel";
import { DeskOverlay } from "./desk-overlay";
import { EmoteBar } from "./emote-bar";
import { FocusPanel } from "./focus-panel";
import { GamesPanel } from "./games-panel";
import { InviteDialog } from "./invite-dialog";
import { Minimap } from "./minimap";
import { PeoplePanel } from "./people-panel";
import { Button, ButtonLink } from "./ui";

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

function socketUrl(): string {
  // next dev cannot proxy WebSockets, so development talks to the service directly.
  if (process.env.NODE_ENV === "development") return "ws://localhost:8081/ws";
  return `${window.location.origin.replace(/^http/, "ws")}/ws`;
}

export function World({ space, reload }: { space: Space; reload: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<WorldScene | null>(null);
  const [inviting, setInviting] = useState(false);
  const [session] = useState(
    () =>
      new WorldSession({
        url: socketUrl(),
        space,
        getToken,
        loadHistory: async () => (await api.messages(space.id)).messages,
        onLayoutChanged: reload,
      }),
  );

  useEffect(() => session.setSpace(space), [session, space]);
  const view = useCallback(() => scene.current?.view() ?? null, []);
  const selfBox = useCallback(() => scene.current?.selfBox() ?? null, []);

  useEffect(() => {
    session.start();
    return () => session.stop();
  }, [session]);

  useEffect(() => {
    let unmount: (() => void) | undefined;
    let cancelled = false;
    void Promise.all([
      import("@/lib/scenes/world-scene"),
      import("@/lib/scenes/tile-scene"),
      // Phaser measures labels once, so the font has to be ready. A missing font is not fatal.
      document.fonts.load('12px "Pixelify Sans Variable"').catch(() => []),
    ]).then(([{ WorldScene }, { mountGame }]) => {
      if (cancelled || !stage.current) return;
      scene.current = new WorldScene(session);
      unmount = mountGame(stage.current, scene.current);
    });
    return () => {
      cancelled = true;
      scene.current = null;
      unmount?.();
    };
  }, [session]);

  useEffect(() => {
    const isTyping = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      Boolean(
        target.closest("input, textarea, select, [contenteditable], dialog"),
      );
    // Arrow keys scroll the message list while it has the focus.
    const scrolls = ({ code, target }: KeyboardEvent) =>
      code.startsWith("Arrow") &&
      target instanceof HTMLElement &&
      Boolean(target.closest("[role=log]"));
    const down = (event: KeyboardEvent) => {
      const direction = KEYS[event.code];
      if (
        !direction ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isTyping(event.target) ||
        scrolls(event)
      )
        return;
      event.preventDefault();
      if (!event.repeat) session.press(direction);
    };
    const up = (event: KeyboardEvent) => {
      const direction = KEYS[event.code];
      if (direction) session.release(direction);
    };
    const halt = () => session.halt();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", halt);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", halt);
    };
  }, [session]);

  const status = useStore(session.store, (state) => state.status);
  const endReason = useStore(session.store, (state) => state.endReason);
  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)_minmax(0,45dvh)] bg-ink md:grid-cols-[minmax(0,1fr)_21rem] md:grid-rows-[auto_minmax(0,1fr)]">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b-3 border-ink bg-white px-4 py-1.5 md:col-span-2">
        <Link href="/dashboard" className="underline underline-offset-4">
          Leave
        </Link>
        <h1 className="mr-auto text-2xl wrap-anywhere">{space.name}</h1>
        <RecordingControls session={session} space={space} reload={reload} />
        {space.role === "owner" && (
          <>
            <button
              type="button"
              className="underline underline-offset-4"
              onClick={() => setInviting(true)}
            >
              Invite
            </button>
            <Link
              href={`/space/${space.id}/edit`}
              className="underline underline-offset-4"
            >
              Edit space
            </Link>
          </>
        )}
        <StatusPill status={status} />
      </header>
      <main className="relative min-h-0 min-w-0 [container-type:size]">
        <div
          ref={stage}
          role="img"
          aria-label={`${space.name}. Move with the arrow keys or WASD, or click a tile to walk there. Drag to look around.`}
          className="absolute inset-0 overflow-hidden [&_canvas]:block [&_canvas]:touch-none"
        />
        <div className="absolute bottom-3 left-3 flex">
          <Button
            aria-label="Zoom out"
            onClick={() => scene.current?.zoomBy(1 / 1.25)}
          >
            −
          </Button>
          <Button
            aria-label="Zoom in"
            onClick={() => scene.current?.zoomBy(1.25)}
          >
            +
          </Button>
        </div>
        <Minimap session={session} view={view} selfBox={selfBox} />
        {space.callsEnabled && <CallDock session={session} />}
        <EmoteBar session={session} />
        <DeskOverlay session={session} isOwner={space.role === "owner"} />
        {status === "closed" && endReason && (
          <Ended reason={endReason} onRejoin={() => session.start()} />
        )}
      </main>
      <SidePanel session={session} isOwner={space.role === "owner"} />
      <InviteDialog
        space={space}
        open={inviting}
        onClose={() => setInviting(false)}
      />
    </div>
  );
}

function RecordingControls({
  session,
  space,
  reload,
}: {
  session: WorldSession;
  space: Space;
  reload: () => void;
}) {
  const recording = useStore(session.store, (state) => state.recording);
  const [failed, setFailed] = useState(false);
  const toggle = async () => {
    setFailed(false);
    try {
      await api.setReplay(space.id, !space.replayEnabled);
      reload();
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      {recording && (
        <p className="flex items-center gap-2 bg-coral px-2">
          <span aria-hidden className="size-3 bg-ink" />
          Recording for replay
        </p>
      )}
      {(space.replayEnabled || space.replayKept) && (
        <Link
          href={`/space/${space.id}/replay`}
          className="underline underline-offset-4"
        >
          Watch replay
        </Link>
      )}
      {space.role === "owner" && (
        <button
          type="button"
          title={
            space.replayEnabled
              ? "Stops recording. What was recorded can be watched until it is 24 hours old"
              : "Keeps up to 24 hours of movement and space chat for members to watch"
          }
          onClick={() => void toggle()}
          className="underline underline-offset-4"
        >
          {space.replayEnabled ? "Turn replay off" : "Turn replay on"}
        </button>
      )}
      {failed && <p role="alert">Replay could not be changed.</p>}
    </>
  );
}

const STATUS: Record<ConnectionStatus, [label: string, color: string]> = {
  connecting: ["Connecting", "bg-butter"],
  connected: ["Connected", "bg-grass"],
  reconnecting: ["Reconnecting", "bg-butter"],
  offline: ["Offline", "bg-coral"],
  closed: ["Disconnected", "bg-coral"],
};

function StatusPill({ status }: { status: ConnectionStatus }) {
  const [label, color] = STATUS[status];
  return (
    <p role="status" className="flex items-center gap-2">
      <span aria-hidden className={`size-3 border-2 border-ink ${color}`} />
      {label}
    </p>
  );
}

const ENDINGS: Record<EndReason, [title: string, body: string]> = {
  replaced: [
    "You joined from another tab",
    "You can be in a space once at a time.",
  ],
  "no-access": [
    "You no longer have access",
    "Ask the owner for a new invite link.",
  ],
  "not-found": ["This space was deleted", "Its owner removed it."],
};

function Ended({
  reason,
  onRejoin,
}: {
  reason: EndReason;
  onRejoin: () => void;
}) {
  const [title, body] = ENDINGS[reason];
  return (
    <div className="absolute inset-0 grid place-content-center bg-ink/55 p-5">
      <div
        role="alertdialog"
        aria-labelledby="ended"
        className="pixel-edge grid max-w-sm gap-3 bg-white p-6"
      >
        <h2 id="ended" className="text-3xl">
          {title}
        </h2>
        <p>{body}</p>
        <div className="flex flex-wrap gap-3">
          {reason === "replaced" && (
            <Button tone="primary" onClick={onRejoin}>
              Continue here
            </Button>
          )}
          <ButtonLink href="/dashboard">Go to your spaces</ButtonLink>
        </div>
      </div>
    </div>
  );
}

function SidePanel({
  session,
  isOwner,
}: {
  session: WorldSession;
  isOwner: boolean;
}) {
  const [tab, setTab] = useState<"people" | "chat" | "focus" | "games">(
    "people",
  );
  const [recipient, setRecipient] = useState("space");
  const [draft, setDraft] = useState("");
  const count = useStore(
    session.store,
    (state) => Object.keys(state.players).length,
  );
  const unread = useStore(session.store, (state) => state.unread);
  useEffect(() => {
    session.setChatVisible(tab === "chat");
  }, [session, tab]);
  const messageTo = useCallback((userId: string) => {
    setRecipient(userId);
    setTab("chat");
  }, []);
  const tabClass =
    "min-h-11 border-b-3 border-ink font-display text-lg aria-selected:border-transparent aria-selected:bg-white not-aria-selected:bg-pond";
  return (
    <aside className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] border-t-3 border-ink bg-white md:border-t-0 md:border-l-3">
      <div role="tablist" aria-label="Side panel" className="grid grid-cols-4">
        <button
          type="button"
          role="tab"
          id="tab-people"
          aria-controls="side"
          aria-selected={tab === "people"}
          className={tabClass}
          onClick={() => setTab("people")}
        >
          People ({count})
        </button>
        <button
          type="button"
          role="tab"
          id="tab-chat"
          aria-controls="side"
          aria-selected={tab === "chat"}
          className={`${tabClass} border-l-3`}
          onClick={() => setTab("chat")}
        >
          Chat{" "}
          {unread > 0 && (
            <span className="ml-1 bg-coral px-2">
              {unread}
              <span className="sr-only"> unread</span>
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          id="tab-focus"
          aria-controls="side"
          aria-selected={tab === "focus"}
          className={`${tabClass} border-l-3`}
          onClick={() => setTab("focus")}
        >
          Focus
        </button>
        <button
          type="button"
          role="tab"
          id="tab-games"
          aria-controls="side"
          aria-selected={tab === "games"}
          className={`${tabClass} border-l-3`}
          onClick={() => setTab("games")}
        >
          Games
        </button>
      </div>
      <div
        role="tabpanel"
        id="side"
        aria-labelledby={`tab-${tab}`}
        className="min-h-0"
      >
        {tab === "people" ? (
          <PeoplePanel session={session} onMessage={messageTo} />
        ) : tab === "focus" ? (
          <FocusPanel session={session} isOwner={isOwner} />
        ) : tab === "games" ? (
          <GamesPanel session={session} isOwner={isOwner} />
        ) : (
          <ChatPanel
            session={session}
            recipient={recipient}
            onRecipient={setRecipient}
            draft={draft}
            onDraft={setDraft}
          />
        )}
      </div>
    </aside>
  );
}
