/** The shared timer as the server describes it. */
export type FocusState = {
  running: boolean;
  startedAt?: string;
  focusSeconds?: number;
  breakSeconds?: number;
  startedBy?: string;
  participants: string[];
  serverTime: string;
};
export type FocusAction =
  | { action: "start"; focusMinutes: number; breakMinutes: number }
  | { action: "join" | "leave" | "stop" };

/** A running timer, with the server's clock translated to this browser's. */
export type FocusTimer = {
  startedAt: number;
  focusMs: number;
  breakMs: number;
  participants: string[];
};

export function focusTimer(
  state: FocusState,
  receivedAt: number,
): FocusTimer | null {
  if (
    !state.running ||
    !state.startedAt ||
    !state.focusSeconds ||
    !state.breakSeconds
  )
    return null;
  const skew = receivedAt - Date.parse(state.serverTime);
  return {
    startedAt: Date.parse(state.startedAt) + skew,
    focusMs: state.focusSeconds * 1000,
    breakMs: state.breakSeconds * 1000,
    participants: state.participants,
  };
}

export type Phase = { name: "focus" | "break"; remainingMs: number };

/** The timer repeats focus then break until someone stops it. */
export function phaseAt(timer: FocusTimer, now: number): Phase {
  const into =
    Math.max(0, now - timer.startedAt) % (timer.focusMs + timer.breakMs);
  return into < timer.focusMs
    ? { name: "focus", remainingMs: timer.focusMs - into }
    : { name: "break", remainingMs: timer.focusMs + timer.breakMs - into };
}

export function clock(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "45 s", "12 min" or "3 h 5 min". */
export function duration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
