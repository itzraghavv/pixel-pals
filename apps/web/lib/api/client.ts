import createClient from "openapi-fetch";
import { exclusive, getToken, refresh, signedIn, signedOut } from "../session";
import type { components, paths } from "./schema";

export type Space = components["schemas"]["Space"];
export type SpaceSummary = components["schemas"]["SpaceSummary"];
export type Element = components["schemas"]["Element"];
export type Avatar = components["schemas"]["Avatar"];
export type FocusSummary = components["schemas"]["FocusSummary"];
export type Pal = components["schemas"]["Pal"];
export type Me = components["schemas"]["Me"];
export type ChatHistoryMessage = components["schemas"]["ChatMessage"];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const PUBLIC = ["/api/v1/sign-in", "/api/v1/sign-up", "/api/v1/auth/"];

async function authorizedFetch(request: Request): Promise<Response> {
  if (PUBLIC.some((path) => new URL(request.url).pathname.startsWith(path)))
    return fetch(request);
  const send = (from: Request, token: string | null) => {
    if (token) from.headers.set("Authorization", `Bearer ${token}`);
    return fetch(from);
  };
  const retry = request.clone();
  const response = await send(request, await getToken());
  if (response.status !== 401) return response;
  const token = await refresh();
  return token ? send(retry, token) : response;
}

const client = createClient<paths>({
  baseUrl:
    typeof window === "undefined"
      ? "http://app.invalid"
      : window.location.origin,
  fetch: authorizedFetch,
});

/** Returns the body, or throws an ApiError with the server's message. */
async function read<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await call;
  if (response.ok && data !== undefined) return data;
  const detail = (
    error as { error?: { code: string; message: string } } | undefined
  )?.error;
  throw new ApiError(
    response.status,
    detail?.code ?? "UNKNOWN",
    detail?.message ?? "The server returned an unexpected response. Try again.",
  );
}

const byId = (id: string) => ({ params: { path: { id } } });

export const api = {
  async signIn(username: string, password: string) {
    const { token } = await read(
      client.POST("/api/v1/sign-in", { body: { username, password } }),
    );
    signedIn(token);
  },
  signUp: (username: string, password: string) =>
    read(client.POST("/api/v1/sign-up", { body: { username, password } })),
  signOut: () =>
    exclusive(async () => {
      await read(client.POST("/api/v1/auth/logout"));
      signedOut();
    }),
  me: () => read(client.GET("/api/v1/me")),
  pal: async () => (await read(client.GET("/api/v1/pal"))).pal,
  setPal: async (body: components["schemas"]["PalInput"]) =>
    (await read(client.PUT("/api/v1/pal", { body }))).pal,
  avatars: async () => (await read(client.GET("/api/v1/avatars"))).avatars,
  setAvatar: (avatarId: string) =>
    read(client.POST("/api/v1/user/metadata", { body: { avatarId } })),
  elements: async () => (await read(client.GET("/api/v1/elements"))).elements,
  maps: async () => (await read(client.GET("/api/v1/maps"))).maps,
  spaces: async () => (await read(client.GET("/api/v1/space/all"))).spaces,
  sharedSpaces: async () =>
    (await read(client.GET("/api/v1/space/shared"))).spaces,
  space: (id: string) => read(client.GET("/api/v1/space/{id}", byId(id))),
  createSpace: (
    body: paths["/api/v1/space"]["post"]["requestBody"]["content"]["application/json"],
  ) => read(client.POST("/api/v1/space", { body })),
  deleteSpace: (id: string) =>
    read(client.DELETE("/api/v1/space/{id}", byId(id))),
  saveLayout: (id: string, body: components["schemas"]["LayoutInput"]) =>
    read(client.PUT("/api/v1/space/{id}/layout", { ...byId(id), body })),
  invite: (id: string) =>
    read(client.POST("/api/v1/space/{id}/invites", byId(id))),
  acceptInvite: (token: string) =>
    read(
      client.POST("/api/v1/invites/{token}/accept", {
        params: { path: { token } },
      }),
    ),
  focus: (id: string) => read(client.GET("/api/v1/space/{id}/focus", byId(id))),
  /** Every recorded event still kept, oldest first. */
  async replay(id: string) {
    const events: components["schemas"]["ReplayEvent"][] = [];
    for (;;) {
      const page = await read(
        client.GET("/api/v1/space/{id}/replay", {
          params: { path: { id }, query: { after: events.at(-1)?.id } },
        }),
      );
      events.push(...page.events);
      // The stream is capped near 20,000, so this only guards against a busy room.
      if (!page.hasMore || events.length >= 30_000)
        return { enabled: page.enabled, events };
    }
  },
  deleteReplay: (id: string) =>
    read(client.DELETE("/api/v1/space/{id}/replay", byId(id))),
  setReplay: (id: string, enabled: boolean) =>
    read(
      client.PUT("/api/v1/space/{id}/replay", {
        ...byId(id),
        body: { enabled },
      }),
    ),
  avToken: (id: string) =>
    read(client.POST("/api/v1/space/{id}/av-token", byId(id))),
  messages: (id: string, before?: string) =>
    read(
      client.GET("/api/v1/space/{id}/messages", {
        params: { path: { id }, query: { before } },
      }),
    ),
  createAvatar: (body: components["schemas"]["AvatarInput"]) =>
    read(client.POST("/api/v1/admin/avatar", { body })),
  deleteAvatar: (id: string) =>
    read(client.DELETE("/api/v1/admin/avatar/{id}", byId(id))),
  createElement: (body: components["schemas"]["ElementInput"]) =>
    read(client.POST("/api/v1/admin/element", { body })),
  updateElement: (id: string, imageUrl: string) =>
    read(
      client.PUT("/api/v1/admin/element/{id}", {
        ...byId(id),
        body: { imageUrl },
      }),
    ),
  deleteElement: (id: string) =>
    read(client.DELETE("/api/v1/admin/element/{id}", byId(id))),
  createMap: (body: components["schemas"]["MapInput"]) =>
    read(client.POST("/api/v1/admin/map", { body })),

  /** Uploads an image straight to storage and returns its public URL. */
  async upload(file: File): Promise<string> {
    if (file.type !== "image/png" && file.type !== "image/webp") {
      throw new ApiError(400, "INVALID_UPLOAD", "Choose a PNG or WebP image.");
    }
    if (file.size > 2 * 1024 * 1024)
      throw new ApiError(
        400,
        "INVALID_UPLOAD",
        "Choose an image of 2 MB or less.",
      );
    const { uploadUrl, publicUrl } = await read(
      client.POST("/api/v1/admin/uploads", {
        body: { contentType: file.type, size: file.size },
      }),
    );
    const stored = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!stored.ok)
      throw new ApiError(
        stored.status,
        "UPLOAD_FAILED",
        "The image could not be stored. Try again.",
      );
    return publicUrl;
  },
};
