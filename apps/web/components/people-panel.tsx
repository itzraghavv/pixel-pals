"use client";

import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { emoteName } from "@/lib/world/emotes";
import { phaseAt } from "@/lib/world/focus";
import {
  CARE_REACH,
  type Player,
  type WorldSession,
} from "@/lib/world/session";
import { AvatarImage } from "./avatar";

export function PeoplePanel({
  session,
  onMessage,
}: {
  session: WorldSession;
  onMessage: (userId: string) => void;
}) {
  const { players, selfId, nearby, focus, emotes } = useStore(session.store);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!focus) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [focus]);
  const status = focus
    ? phaseAt(focus, now).name === "focus"
      ? "Focusing"
      : "On break"
    : "";
  const people = Object.values(players).sort(
    (a, b) =>
      Number(b.userId === selfId) - Number(a.userId === selfId) ||
      Number(nearby.includes(b.userId)) - Number(nearby.includes(a.userId)) ||
      a.username.localeCompare(b.username),
  );
  return (
    <div className="h-full overflow-y-auto">
      <ul>
        {people.map((person) => {
          const isSelf = person.userId === selfId;
          const self = selfId ? players[selfId] : undefined;
          return (
            <li
              key={person.userId}
              data-user={person.username}
              data-tile={`${person.x},${person.y}`}
              className="flex flex-wrap items-center gap-1 pr-3"
            >
              <button
                type="button"
                title="Show on the map"
                onClick={() => session.locate(person.userId)}
                className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left -outline-offset-3 hover:bg-floor"
              >
                <AvatarImage url={person.avatarUrl} size={28} />
                <span className="truncate">
                  {person.username}
                  {isSelf && " (you)"}
                </span>
                {emotes[person.userId] && (
                  <span
                    role="img"
                    aria-label={emoteName(emotes[person.userId]!.emoji)}
                  >
                    {emotes[person.userId]!.emoji}
                  </span>
                )}
                {nearby.includes(person.userId) && (
                  <span className="bg-butter px-2 text-sm">Nearby</span>
                )}
                {focus?.participants.includes(person.userId) && (
                  <span className="bg-pond px-2 text-sm">{status}</span>
                )}
              </button>
              {!isSelf && (
                <button
                  type="button"
                  onClick={() => onMessage(person.userId)}
                  aria-label={`Message ${person.username}`}
                  className="px-2 py-1 underline underline-offset-4"
                >
                  Message
                </button>
              )}
              {person.pal && self && (
                <PalRow session={session} owner={person} self={self} />
              )}
            </li>
          );
        })}
      </ul>
      {people.length === 1 && (
        <p className="px-4 py-3 text-slate">Nobody else is here right now.</p>
      )}
    </div>
  );
}

function PalRow({
  session,
  owner,
  self,
}: {
  session: WorldSession;
  owner: Player;
  self: Player;
}) {
  const pal = owner.pal!;
  const near =
    Math.max(Math.abs(owner.x - self.x), Math.abs(owner.y - self.y)) <=
    CARE_REACH;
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
          onClick={() => session.care(owner.userId, action)}
          className="underline underline-offset-4 disabled:opacity-45"
        >
          {action === "pet" ? "Pet" : "Feed"}
        </button>
      ))}
    </div>
  );
}
