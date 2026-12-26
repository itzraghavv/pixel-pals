"use client";

import { memo, useEffect, useState } from "react";
import { useStore } from "zustand";
import { emoteName } from "@/lib/world/emotes";
import { phaseAt, type FocusTimer } from "@/lib/world/focus";
import {
  CARE_REACH,
  type Player,
  type WorldSession,
} from "@/lib/world/session";
import { AvatarImage } from "./avatar";
import { useNames } from "./use-names";

export function PeoplePanel({
  session,
  onMessage,
}: {
  session: WorldSession;
  onMessage: (userId: string) => void;
}) {
  // Names only: positions change with every step, and must not redraw the list.
  const names = useNames(session);
  const selfId = useStore(session.store, (state) => state.selfId);
  const nearby = useStore(session.store, (state) => state.nearby);
  const people = Object.keys(names).sort(
    (a, b) =>
      Number(b === selfId) - Number(a === selfId) ||
      Number(nearby.includes(b)) - Number(nearby.includes(a)) ||
      names[a]!.localeCompare(names[b]!),
  );
  return (
    <div className="h-full overflow-y-auto">
      <ul>
        {people.map((id) => (
          <Person key={id} session={session} id={id} onMessage={onMessage} />
        ))}
      </ul>
      {people.length === 1 && (
        <p className="px-4 py-3 text-slate">Nobody else is here right now.</p>
      )}
    </div>
  );
}

/** Follows one person, so a step redraws only the row of whoever took it. */
const Person = memo(function Person({
  session,
  id,
  onMessage,
}: {
  session: WorldSession;
  id: string;
  onMessage: (userId: string) => void;
}) {
  const person = useStore(session.store, (state) => state.players[id]);
  const isSelf = useStore(session.store, (state) => state.selfId === id);
  const isNearby = useStore(session.store, (state) =>
    state.nearby.includes(id),
  );
  const emote = useStore(session.store, (state) => state.emotes[id]?.emoji);
  const focus = useStore(session.store, (state) =>
    state.focus?.participants.includes(id) ? state.focus : null,
  );
  if (!person) return null;
  return (
    <li
      data-user={person.username}
      data-tile={`${person.x},${person.y}`}
      className="flex flex-wrap items-center gap-1 pr-3"
    >
      <button
        type="button"
        title="Show on the map"
        onClick={() => session.locate(id)}
        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left -outline-offset-3 hover:bg-floor"
      >
        <AvatarImage url={person.avatarUrl} size={28} />
        <span className="truncate">
          {person.username}
          {isSelf && " (you)"}
        </span>
        {emote && (
          <span role="img" aria-label={emoteName(emote)}>
            {emote}
          </span>
        )}
        {isNearby && <span className="bg-butter px-2 text-sm">Nearby</span>}
        {focus && <FocusStatus timer={focus} />}
      </button>
      {!isSelf && (
        <button
          type="button"
          onClick={() => onMessage(id)}
          aria-label={`Message ${person.username}`}
          className="px-2 py-1 underline underline-offset-4"
        >
          Message
        </button>
      )}
      {person.pal && <PalRow session={session} ownerId={id} pal={person.pal} />}
    </li>
  );
});

function FocusStatus({ timer }: { timer: FocusTimer }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="bg-pond px-2 text-sm">
      {phaseAt(timer, now).name === "focus" ? "Focusing" : "On break"}
    </span>
  );
}

function PalRow({
  session,
  ownerId,
  pal,
}: {
  session: WorldSession;
  ownerId: string;
  pal: NonNullable<Player["pal"]>;
}) {
  const near = useStore(session.store, ({ players, selfId }) => {
    const owner = players[ownerId];
    const self = selfId ? players[selfId] : undefined;
    return (
      !!owner &&
      !!self &&
      Math.max(Math.abs(owner.x - self.x), Math.abs(owner.y - self.y)) <=
        CARE_REACH
    );
  });
  return (
    <div className="flex basis-full items-center gap-2 pr-1 pb-2 pl-15 text-sm">
      <span className="min-w-0 flex-1 truncate text-slate">
        {pal.name}, level {pal.level}, {pal.mood}
      </span>
      {(["pet", "feed"] as const).map((action) => (
        <button
          key={action}
          type="button"
          disabled={!near}
          title={near ? undefined : "Walk closer first"}
          aria-label={`${action === "pet" ? "Pet" : "Feed"} ${pal.name}`}
          onClick={() => session.care(ownerId, action)}
          className="underline underline-offset-4 disabled:opacity-45"
        >
          {action === "pet" ? "Pet" : "Feed"}
        </button>
      ))}
    </div>
  );
}
