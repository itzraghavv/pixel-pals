import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { WorldSession } from "@/lib/world/session";

/** Everyone's username by user ID. Redraws when someone comes or goes, not when they move. */
export const useNames = (session: WorldSession): Record<string, string> =>
  useStore(
    session.store,
    useShallow((state) =>
      Object.fromEntries(
        Object.values(state.players).map((p) => [p.userId, p.username]),
      ),
    ),
  );
