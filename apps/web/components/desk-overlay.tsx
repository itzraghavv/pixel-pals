"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { MAX_DESKS } from "@/lib/world/desk";
import type { WorldSession } from "@/lib/world/session";
import { Button } from "./ui";

// The editor is large, so it loads only when someone opens a desk.
const DeskEditor = dynamic(
  () => import("./desk-editor").then((module) => module.DeskEditor),
  { ssr: false, loading: () => <p className="p-4">Opening the desk…</p> },
);

/** What a desk adds on top of the map: opening it, and for owners, placing one. */
export function DeskOverlay({
  session,
  isOwner,
}: {
  session: WorldSession;
  isOwner: boolean;
}) {
  const desk = useStore(session.store, (state) => state.desk);
  const full = useStore(
    session.store,
    (state) => state.desks.length >= MAX_DESKS,
  );
  const onDesk = useStore(session.store, (state) => {
    const self = state.selfId ? state.players[state.selfId] : undefined;
    return state.desks.some((d) => d.x === self?.x && d.y === self?.y);
  });
  const connected = useStore(
    session.store,
    (state) => state.status === "connected",
  );
  const place = isOwner && connected && !onDesk && (
    <Button disabled={full} onClick={() => session.placeDesk()}>
      {full ? `This space has ${MAX_DESKS} desks, the most` : "Put a desk here"}
    </Button>
  );
  if (!desk) return <Actions>{place}</Actions>;
  return (
    <AtDesk key={desk.id} session={session} isOwner={isOwner} place={place} />
  );
}

/** Above the reaction buttons, which take two rows on narrow screens. */
function Actions({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute right-3 bottom-28 left-3 flex flex-wrap justify-end gap-2 *:pointer-events-auto sm:bottom-18">
      {children}
    </div>
  );
}

function AtDesk({
  session,
  isOwner,
  place,
}: {
  session: WorldSession;
  isOwner: boolean;
  place: ReactNode;
}) {
  const desk = useStore(session.store, (state) => state.desk)!;
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Actions>
        {place}
        <Button
          tone="primary"
          className="whitespace-nowrap"
          onClick={() => {
            session.halt();
            setOpen(true);
          }}
        >
          Open the desk editor
        </Button>
      </Actions>
    );
  return (
    <DeskEditor
      key={desk.doc.doc.clientID}
      session={session}
      isOwner={isOwner}
      onClose={() => setOpen(false)}
    />
  );
}
