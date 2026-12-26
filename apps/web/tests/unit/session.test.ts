import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  exclusive,
  getToken,
  refresh,
  safeNext,
  signedIn,
  useSession,
} from "../../lib/session";

const token = (seconds: number, userId = "me") =>
  `x.${btoa(JSON.stringify({ userId, exp: Date.now() / 1000 + seconds }))}.y`;
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

beforeEach(() => vi.stubGlobal("navigator", {}));
afterEach(() => vi.unstubAllGlobals());

test("only same-site paths are followed after sign-in", () => {
  expect(safeNext("/space/1?a=b")).toBe("/space/1?a=b");
  for (const bad of [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
    "javascript:alert(1)",
    "",
    null,
  ]) {
    expect(safeNext(bad)).toBe("/dashboard");
  }
});

test("a fresh token is reused and an expiring one refreshed once", async () => {
  const fresh = token(900);
  const fetch = vi.fn(async () => reply(200, { token: fresh }));
  vi.stubGlobal("fetch", fetch);
  signedIn(token(10));
  expect(await Promise.all([getToken(), getToken()])).toEqual([fresh, fresh]);
  expect(await getToken()).toBe(fresh);
  expect(fetch).toHaveBeenCalledOnce();
});

test("a late rejection does not undo a sign-in that happened meanwhile", async () => {
  useSession.setState({ status: "loading", token: null });
  let answer = (_: Response) => {};
  vi.stubGlobal(
    "fetch",
    () => new Promise<Response>((resolve) => (answer = resolve)),
  );
  const pending = refresh();
  const fresh = token(900);
  signedIn(fresh);
  answer(reply(401, {}));
  expect(await pending).toBe(fresh);
  expect(useSession.getState().status).toBe("in");
});

test("a rejected refresh signs out, but a server failure does not", async () => {
  signedIn(token(900));
  vi.stubGlobal("fetch", async () => reply(503, {}));
  await expect(refresh()).rejects.toThrow();
  expect(useSession.getState().status).toBe("in");
  vi.stubGlobal("fetch", async () => reply(401, {}));
  expect(await refresh()).toBeNull();
  expect(useSession.getState().status).toBe("out");
});

test("a token for another account reloads the page instead of being used", async () => {
  const reload = vi.fn();
  vi.stubGlobal("window", { location: { reload } });
  const mine = token(10);
  signedIn(mine);
  vi.stubGlobal("fetch", async () => reply(200, { token: token(900, "you") }));
  await expect(refresh()).rejects.toThrow("someone else");
  expect(reload).toHaveBeenCalledOnce();
  expect(useSession.getState().token).toBe(mine);
});

test("a renewal ignores this computer's clock", async () => {
  signedIn(token(900));
  const next = token(1800);
  vi.stubGlobal("fetch", async () => reply(200, { token: next }));
  expect(await getToken(true)).toBe(next);
});

test("signing out waits for its turn", async () => {
  let queue = Promise.resolve<unknown>(undefined);
  const request = (_: string, task: () => Promise<unknown>) =>
    (queue = queue.then(task));
  vi.stubGlobal("navigator", { locks: { request } });
  const order: string[] = [];
  await Promise.all([
    exclusive(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push("refresh");
    }),
    exclusive(async () => void order.push("sign out")),
  ]);
  expect(order).toEqual(["refresh", "sign out"]);
});
