"use client";

import { useEffect } from "react";
import { useStore } from "zustand";
import { emoteForKey, EMOTES } from "@/lib/world/emotes";
import type { WorldSession } from "@/lib/world/session";

/** Reaction buttons over the map, with number keys as shortcuts. */
export function EmoteBar({ session }: { session: WorldSession }) {
  const connected = useStore(
    session.store,
    (state) => state.status === "connected",
  );

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const emoji = emoteForKey(event.code);
      if (
        !emoji ||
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
      session.emote(emoji);
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [session]);

  return (
    <div
      role="toolbar"
      aria-label="Reactions"
      className="absolute right-3 bottom-3 grid grid-cols-3 gap-1 sm:flex"
    >
      {EMOTES.map(({ emoji, name }, index) => (
        <button
          key={emoji}
          type="button"
          aria-label={name}
          aria-keyshortcuts={String(index + 1)}
          title={`${name} (${index + 1})`}
          disabled={!connected}
          onClick={() => session.emote(emoji)}
          className="size-11 border-3 border-ink bg-white text-xl hover:bg-butter disabled:opacity-45"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
