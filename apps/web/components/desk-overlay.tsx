"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useStore } from "zustand";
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
  const onDesk = useStore(session.store, (state) => {
    const self = state.selfId ? state.players[state.selfId] : undefined;
    return state.desks.some((d) => d.x === self?.x && d.y === self?.y);
  });
  const connected = useStore(
    session.store,
    (state) => state.status === "connected",
  );
  return (
    <>
      {isOwner && connected && !onDesk && (
        // Above the reaction buttons, which take two rows on narrow screens.
        <div className="absolute right-3 bottom-28 flex sm:bottom-18">
          <Button onClick={() => session.placeDesk()}>Put a desk here</Button>
        </div>
      )}
      {desk && <AtDesk key={desk.id} session={session} isOwner={isOwner} />}
    </>
  );
}

function AtDesk({
  session,
  isOwner,
}: {
  session: WorldSession;
  isOwner: boolean;
}) {
  const desk = useStore(session.store, (state) => state.desk)!;
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <div className="absolute right-3 bottom-28 flex sm:bottom-18">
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
      </div>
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
