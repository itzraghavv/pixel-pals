import {
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type LocalTrack,
  type RemoteParticipant,
} from "livekit-client";
import { createStore } from "zustand/vanilla";
import { ApiError } from "../api/client";
import type { WorldSession } from "../world/session";
import { audience, signalUrl, volumeAt } from "./rules";

export type Devices = {
  mic: boolean;
  camera: boolean;
  micId?: string;
  cameraId?: string;
};

export type Person = {
  userId: string;
  self: boolean;
  video: Track | null;
  muted: boolean;
  /** Whether they are in the call, as opposed to only standing nearby. */
  inCall: boolean;
};

export type CallState = {
  phase: "idle" | "connecting" | "joined";
  mic: boolean;
  camera: boolean;
  people: Person[];
  notice: string | null;
  /** The browser refused to play sound until the next click. */
  silenced: boolean;
};

const IDLE: CallState = {
  phase: "idle",
  mic: false,
  camera: false,
  people: [],
  notice: null,
  silenced: false,
};

type Credentials = { url: string; token: string };

/**
 * One space's voice and video. The realtime service decides who is nearby; this
 * only lets those people subscribe to us, and only subscribes to them. LiveKit
 * enforces the first rule, so a modified client cannot listen in from afar.
 */
export class Call {
  readonly store = createStore<CallState>(() => IDLE);
  private room: Room | null = null;
  private unwatch: (() => void) | null = null;
  private allowed = "";
  /** Devices this call opened, so that leaving can close them at any point. */
  private devices: LocalTrack[] = [];
  private readonly opening = new Map<"mic" | "camera", Room>();

  constructor(
    private readonly session: WorldSession,
    private readonly getCredentials: () => Promise<Credentials>,
  ) {}

  async join(devices: Devices): Promise<void> {
    if (this.room) return;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: { deviceId: devices.micId },
      videoCaptureDefaults: {
        deviceId: devices.cameraId,
        resolution: VideoPresets.h360.resolution,
      },
    });
    this.room = room;
    this.store.setState({ ...IDLE, phase: "connecting" });
    try {
      const { url, token } = await this.getCredentials();
      if (this.room !== room) return;
      this.listen(room);
      await room.connect(signalUrl(url, window.location.origin), token, {
        autoSubscribe: false,
      });
    } catch (error) {
      if (this.room !== room) return;
      this.leave(
        error instanceof ApiError
          ? error.message
          : "The call could not be reached. Try again.",
      );
      return;
    }
    if (this.room !== room) return void room.disconnect();
    this.allowed = "-";
    // Permissions go first, so nothing is ever published to the whole space.
    this.apply();
    // The space closed while connecting, and that ended the call.
    if (this.room !== room) return;
    this.unwatch = this.session.store.subscribe(() => this.apply());
    this.store.setState({ phase: "joined", silenced: !room.canPlaybackAudio });
    if (devices.mic) await this.setMic(true);
    if (devices.camera && this.room === room) await this.setCamera(true);
  }

  leave(notice: string | null = null): void {
    const room = this.room;
    this.room = null;
    this.unwatch?.();
    this.unwatch = null;
    this.devices.forEach((track) => track.stop());
    this.devices = [];
    void room?.disconnect();
    this.store.setState({ ...IDLE, notice });
  }

  setMic = (on: boolean) => this.setDevice("mic", on);
  setCamera = (on: boolean) => this.setDevice("camera", on);

  enableSound(): void {
    void this.room?.startAudio();
  }

  private async setDevice(kind: "mic" | "camera", on: boolean): Promise<void> {
    const room = this.room;
    if (!room || this.opening.get(kind) === room) return;
    const local = room.localParticipant;
    const source =
      kind === "mic" ? Track.Source.Microphone : Track.Source.Camera;
    this.store.setState({ notice: null });
    this.opening.set(kind, room);
    try {
      if (on && !local.getTrackPublication(source)) {
        await this.open(room, kind);
      } else {
        await (kind === "mic"
          ? local.setMicrophoneEnabled(on)
          : local.setCameraEnabled(on));
      }
    } catch {
      if (this.room !== room) return;
      this.store.setState({
        notice: `Your ${kind === "mic" ? "microphone" : "camera"} could not be started. Check the browser's permission.`,
      });
    } finally {
      if (this.opening.get(kind) === room) this.opening.delete(kind);
    }
    this.refresh();
  }

  /** Opens a device for the first time, unless they leave while it starts. */
  private async open(room: Room, kind: "mic" | "camera"): Promise<void> {
    const local = room.localParticipant;
    const tracks = await local.createTracks(
      kind === "mic" ? { audio: true } : { video: true },
    );
    if (this.room !== room) return tracks.forEach((track) => track.stop());
    this.devices.push(...tracks);
    try {
      await Promise.all(tracks.map((track) => local.publishTrack(track)));
    } catch (error) {
      tracks.forEach((track) => track.stop());
      throw error;
    }
  }

  private listen(room: Room): void {
    const apply = () => this.apply();
    room
      .on(RoomEvent.ParticipantConnected, apply)
      .on(RoomEvent.ParticipantDisconnected, apply)
      .on(RoomEvent.TrackPublished, apply)
      .on(RoomEvent.TrackUnpublished, apply)
      .on(RoomEvent.TrackSubscriptionPermissionChanged, apply)
      .on(RoomEvent.TrackSubscribed, (track, _, participant) => {
        // An element that is not in the page still plays.
        if (track.kind === Track.Kind.Audio) track.attach();
        this.volume(participant);
        this.refresh();
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach();
        this.refresh();
      })
      .on(RoomEvent.TrackMuted, () => this.refresh())
      .on(RoomEvent.TrackUnmuted, () => this.refresh())
      .on(RoomEvent.LocalTrackPublished, () => this.refresh())
      .on(RoomEvent.LocalTrackUnpublished, () => this.refresh())
      .on(RoomEvent.Reconnected, apply)
      .on(RoomEvent.AudioPlaybackStatusChanged, () =>
        this.store.setState({ silenced: !room.canPlaybackAudio }),
      )
      .on(RoomEvent.Disconnected, (reason) => {
        if (this.room !== room) return;
        this.leave(
          reason === DisconnectReason.DUPLICATE_IDENTITY
            ? "You joined the call from another tab."
            : "The call disconnected.",
        );
      });
  }

  /** Brings permissions, subscriptions and volumes in line with who is nearby. */
  private apply(): void {
    const room = this.room;
    if (!room) return;
    const state = this.session.store.getState();
    if (state.status === "closed") return this.leave();
    const peers = audience(state);
    const key = peers.join();
    if (key !== this.allowed) {
      this.allowed = key;
      room.localParticipant.setTrackSubscriptionPermissions(
        false,
        peers.map((participantIdentity) => ({
          participantIdentity,
          allowAll: true,
        })),
      );
    }
    for (const participant of room.remoteParticipants.values()) {
      const wanted = peers.includes(participant.identity);
      for (const publication of participant.trackPublications.values()) {
        if (publication.isDesired !== wanted) publication.setSubscribed(wanted);
      }
      this.volume(participant);
    }
    this.refresh();
  }

  private volume(participant: RemoteParticipant): void {
    const { players, selfId } = this.session.store.getState();
    const self = selfId ? players[selfId] : undefined;
    const other = players[participant.identity];
    if (self && other) participant.setVolume(volumeAt(self, other));
  }

  private refresh(): void {
    const room = this.room;
    if (!room || this.store.getState().phase === "idle") return;
    const state = this.session.store.getState();
    const local = room.localParticipant;
    const people = [local.identity, ...audience(state)].map((userId, i) => {
      const participant = i === 0 ? local : room.remoteParticipants.get(userId);
      const camera = participant?.getTrackPublication(Track.Source.Camera);
      return {
        userId,
        self: i === 0,
        video: camera && !camera.isMuted ? (camera.track ?? null) : null,
        muted: !participant?.isMicrophoneEnabled,
        inCall: Boolean(participant),
      };
    });
    const next = {
      people,
      mic: local.isMicrophoneEnabled,
      camera: local.isCameraEnabled,
    };
    const now = this.store.getState();
    const same =
      next.mic === now.mic &&
      next.camera === now.camera &&
      people.length === now.people.length &&
      people.every((person, i) => {
        const old = now.people[i]!;
        return (
          person.userId === old.userId &&
          person.video === old.video &&
          person.muted === old.muted &&
          person.inCall === old.inCall
        );
      });
    // Walking updates the session many times a second; only redraw on a change.
    if (!same) this.store.setState(next);
  }
}
