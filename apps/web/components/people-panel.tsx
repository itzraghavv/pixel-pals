"use client";

import { useStore } from "zustand";
import type { WorldSession } from "@/lib/world/session";
import { AvatarImage } from "./avatar";

export function PeoplePanel({
  session,
  onMessage,
}: {
  session: WorldSession;
  onMessage: (userId: string) => void;
}) {
  const { players, selfId, nearby } = useStore(session.store);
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
          return (
            <li
              key={person.userId}
              data-user={person.username}
              data-tile={`${person.x},${person.y}`}
              className="flex items-center gap-1 pr-3"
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
                {nearby.includes(person.userId) && (
                  <span className="bg-butter px-2 text-sm">Nearby</span>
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
