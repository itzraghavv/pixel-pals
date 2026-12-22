import { create } from "zustand";

type Session = { status: "loading" | "in" | "out"; token: string | null };

/** The access token lives only in memory. The refresh token is an HttpOnly cookie. */
export const useSession = create<Session>(() => ({
  status: "loading",
  token: null,
}));

export const signedIn = (token: string) =>
  useSession.setState({ status: "in", token });
export const signedOut = () =>
  useSession.setState({ status: "out", token: null });

export function tokenExpiry(token: string): number {
  try {
    const payload = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(payload)) as { exp: number }).exp * 1000;
  } catch {
    return 0;
  }
}

let refreshing: Promise<string | null> | null = null;

/** Resolves to null when signed out. Rejects when the server cannot be reached. */
export function refresh(): Promise<string | null> {
  refreshing ??= exclusive(async () => {
    const before = useSession.getState().token;
    const response = await fetch("/api/v1/auth/refresh", { method: "POST" });
    if (response.status === 401) {
      // Someone may have signed in while this was on its way.
      const { token } = useSession.getState();
      if (token && token !== before) return token;
      signedOut();
      return null;
    }
    if (!response.ok) throw new Error("Could not reach the server");
    const { token } = (await response.json()) as { token: string };
    signedIn(token);
    return token;
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

// Each refresh token works once, so tabs opened together must take turns.
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  return navigator.locks
    ? navigator.locks.request("pixel-pals-refresh", task)
    : task();
}

export async function getToken(): Promise<string | null> {
  const { token, status } = useSession.getState();
  if (token && tokenExpiry(token) > Date.now() + 30_000) return token;
  return status === "out" ? null : refresh();
}

/** Only same-site paths are followed after signing in. */
export function safeNext(
  next: string | null | undefined,
  fallback = "/dashboard",
): string {
  if (!next) return fallback;
  try {
    const url = new URL(next, "http://app.invalid");
    return next.startsWith("/") && url.origin === "http://app.invalid"
      ? url.pathname + url.search + url.hash
      : fallback;
  } catch {
    return fallback;
  }
}
