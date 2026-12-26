import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { WorldSession } from "../../lib/world/session";

const rooms = vi.hoisted(() => [] as unknown[]);

vi.mock("livekit-client", () => {
  class Room {
    remoteParticipants = new Map();
    canPlaybackAudio = true;
    connect = vi.fn(async () => {});
    disconnect = vi.fn(async () => {});
    localParticipant = {
      identity: "me",
      setTrackSubscriptionPermissions: vi.fn(),
      getTrackPublication: vi.fn(),
      createTracks: vi.fn(),
      publishTrack: vi.fn(async () => {}),
      setMicrophoneEnabled: vi.fn(async () => {}),
      setCameraEnabled: vi.fn(async () => {}),
    };
    constructor() {
      rooms.push(this);
    }
    on() {
      return this;
    }
  }
  return {
    Room,
    RoomEvent: {},
    DisconnectReason: {},
    Track: { Source: { Camera: "camera", Microphone: "microphone" }, Kind: {} },
    VideoPresets: { h360: { resolution: {} } },
  };
});

const { Call } = await import("../../lib/av/call");
const { ApiError } = await import("../../lib/api/client");

type FakeRoom = {
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  localParticipant: Record<string, ReturnType<typeof vi.fn>>;
};
const room = () => rooms.at(-1) as FakeRoom;

/** Lets everything that is already settled run. */
const settle = () => new Promise((done) => setTimeout(done));

function setup(
  credentials = async () => ({ url: "ws://livekit", token: "token" }),
) {
  const store = createStore(() => ({
    status: "connected",
    selfId: "me",
    nearby: ["me"],
    players: {},
  }));
  const session = { store } as unknown as WorldSession;
  return { store, call: new Call(session, credentials) };
}

const nothing = { mic: false, camera: false };

describe("a call", () => {
  beforeEach(() => {
    rooms.length = 0;
    vi.stubGlobal("window", { location: { origin: "http://localhost" } });
  });

  it("does not look joined when the space closed while it was connecting", async () => {
    const { store, call } = setup();
    const joining = call.join({ mic: true, camera: true });
    room().connect.mockImplementation(async () =>
      store.setState({ status: "closed" }),
    );
    await joining;
    expect(call.store.getState().phase).toBe("idle");
    expect(room().localParticipant.createTracks).not.toHaveBeenCalled();
    expect(room().disconnect).toHaveBeenCalled();
  });

  it("closes a camera that opens after leaving, without an error", async () => {
    const { call } = setup();
    await call.join(nothing);
    const track = { stop: vi.fn() };
    let opened = (_: unknown[]) => {};
    room().localParticipant.createTracks!.mockReturnValue(
      new Promise((done) => (opened = done)),
    );
    const starting = call.setCamera(true);
    call.leave();
    opened([track]);
    await starting;
    expect(track.stop).toHaveBeenCalled();
    expect(room().localParticipant.publishTrack).not.toHaveBeenCalled();
    expect(call.store.getState().notice).toBeNull();
  });

  it("closes a camera at once when leaving while it is being published", async () => {
    const { call } = setup();
    await call.join(nothing);
    const track = { stop: vi.fn() };
    let fail = (_: Error) => {};
    const local = room().localParticipant;
    local.createTracks!.mockResolvedValue([track]);
    local.publishTrack!.mockReturnValue(
      new Promise((_, reject) => (fail = reject)),
    );
    const starting = call.setCamera(true);
    await settle();
    call.leave();
    expect(track.stop).toHaveBeenCalled();
    fail(new Error("timed out"));
    await starting;
    expect(call.store.getState().notice).toBeNull();
  });

  it("explains a device that cannot be opened", async () => {
    const { call } = setup();
    await call.join(nothing);
    room().localParticipant.createTracks!.mockRejectedValue(new Error("no"));
    await call.setMic(true);
    expect(call.store.getState().notice).toContain("microphone");
  });

  it("shows why the server refused", async () => {
    const { call } = setup(async () => {
      throw new ApiError(503, "AV_DISABLED", "Calls are not set up");
    });
    await call.join(nothing);
    expect(call.store.getState().notice).toBe("Calls are not set up");
  });
});
