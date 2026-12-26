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

function claims(token: string): { exp?: number; userId?: string } {
  try {
    const payload = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload)) as { exp?: number; userId?: string };
  } catch {
    return {};
  }
}

const tokenExpiry = (token: string) => (claims(token).exp ?? 0) * 1000;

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
    if (before && claims(before).userId !== claims(token).userId) {
      // Another tab changed the account; this page still shows the previous one.
      window.location.reload();
      throw new Error("You signed in as someone else. Reload the page.");
    }
    signedIn(token);
    return token;
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

// Each refresh token works once, so tabs opened together must take turns. Signing out takes
// a turn too, or a refresh finishing just after it would sign the person back in.
export function exclusive<T>(task: () => Promise<T>): Promise<T> {
  return navigator.locks
    ? navigator.locks.request("pixel-pals-refresh", task)
    : task();
}

/** renew asks for a new token even if this computer's clock says the current one is valid. */
export async function getToken(renew = false): Promise<string | null> {
  const { token, status } = useSession.getState();
  if (!renew && token && tokenExpiry(token) > Date.now() + 30_000) return token;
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
    // Cleaning up "/.//host" leaves "//host", which browsers read as another site.
    return next.startsWith("/") &&
      url.origin === "http://app.invalid" &&
      !url.pathname.startsWith("//")
      ? url.pathname + url.search + url.hash
      : fallback;
  } catch {
    return fallback;
  }
}
