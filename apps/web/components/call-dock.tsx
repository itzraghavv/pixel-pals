"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { api } from "@/lib/api/client";
import type { Call, Devices, Person } from "@/lib/av/call";
import type { WorldSession } from "@/lib/world/session";
import { Button, Dialog } from "./ui";

/** Tells the desk editor how much room the call takes at the top of the map. */
function reserveSpace(element: HTMLElement | null) {
  const stage = element?.parentElement;
  if (!element || !stage) return;
  const observer = new ResizeObserver(() => {
    const height = element.offsetTop + element.offsetHeight + 12;
    stage.style.setProperty("--call-height", `${height}px`);
  });
  observer.observe(element);
  return () => {
    observer.disconnect();
    stage.style.removeProperty("--call-height");
  };
}

/** Voice and video with the people nearby. LiveKit is only downloaded on first use. */
export function CallDock({ session }: { session: WorldSession }) {
  const [call, setCall] = useState<Call | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => () => call?.leave(), [call]);

  const choose = async () => {
    setFailed(false);
    try {
      if (!call) {
        const { Call } = await import("@/lib/av/call");
        setCall(new Call(session, () => api.avToken(session.space.id)));
      }
      setOpen(true);
    } catch {
      setFailed(true);
    }
  };
  const join = (devices: Devices) => {
    setOpen(false);
    void call?.join(devices);
  };

  return (
    <>
      {call ? (
        <InCall call={call} session={session} onJoin={() => void choose()} />
      ) : (
        <div ref={reserveSpace} className="absolute top-3 left-3 flex">
          <Button onClick={() => void choose()}>Join call</Button>
          {failed && <p role="alert">The call could not be loaded.</p>}
        </div>
      )}
      <Dialog title="Join the call" open={open} onClose={() => setOpen(false)}>
        <DeviceCheck onJoin={join} onCancel={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function DeviceCheck({
  onJoin,
  onCancel,
}: {
  onJoin: (devices: Devices) => void;
  onCancel: () => void;
}) {
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(false);
  const [micId, setMicId] = useState<string>();
  const [cameraId, setCameraId] = useState<string>();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const preview = useRef<HTMLVideoElement>(null);

  // Opening the chosen devices asks for permission, which also reveals their names.
  useEffect(() => {
    let stream: MediaStream | undefined;
    let cancelled = false;
    const open = async () => {
      setProblem(null);
      try {
        if (mic || camera) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: mic && { deviceId: micId },
            video: camera && { deviceId: cameraId },
          });
        }
        const found = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return stream?.getTracks().forEach((t) => t.stop());
        setDevices(found);
        if (preview.current) preview.current.srcObject = stream ?? null;
      } catch {
        if (!cancelled)
          setProblem(
            "Your devices could not be opened. Allow them in the browser, or join to listen only.",
          );
      }
    };
    void open();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [mic, camera, micId, cameraId]);

  const picker = (
    kind: MediaDeviceKind,
    label: string,
    value: string | undefined,
    onPick: (id: string) => void,
  ) => {
    const options = devices.filter((d) => d.kind === kind && d.deviceId);
    return (
      options.length > 1 && (
        <select
          aria-label={label}
          value={value ?? options[0]!.deviceId}
          onChange={(event) => onPick(event.target.value)}
          className="w-full border-3 border-ink bg-white px-3 py-2"
        >
          {options.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `${label} ${i + 1}`}
            </option>
          ))}
        </select>
      )
    );
  };

  return (
    <div className="grid gap-4">
      <p>
        People standing near you can see and hear you. Walk away and they
        cannot.
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={mic}
          onChange={(event) => setMic(event.target.checked)}
        />
        Use microphone
      </label>
      {mic && picker("audioinput", "Microphone", micId, setMicId)}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={camera}
          onChange={(event) => setCamera(event.target.checked)}
        />
        Use camera
      </label>
      {camera && picker("videoinput", "Camera", cameraId, setCameraId)}
      {camera && (
        <video
          ref={preview}
          autoPlay
          muted
          playsInline
          aria-label="Camera preview"
          className="aspect-video w-full -scale-x-100 border-3 border-ink bg-ink"
        />
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="flex flex-wrap gap-3">
        <Button
          tone="primary"
          onClick={() =>
            onJoin({
              mic: mic && !problem,
              camera: camera && !problem,
              micId,
              cameraId,
            })
          }
        >
          Join
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

function InCall({
  call,
  session,
  onJoin,
}: {
  call: Call;
  session: WorldSession;
  onJoin: () => void;
}) {
  const { phase, mic, camera, people, notice, silenced } = useStore(call.store);
  return (
    // The right gap keeps the call clear of the Map button, and of the minimap while it is open.
    // On a narrow screen an open desk editor needs the room, so only the buttons stay.
    <section
      ref={reserveSpace}
      aria-label="Call"
      className="pointer-events-none absolute top-3 right-24 left-3 flex peer-data-open/map:right-40 md:peer-data-open/map:right-52 [@container(max-height:20rem)]:peer-data-open/map:right-72 max-md:in-[main:has(#desk-editor)]:right-24! flex-col items-start gap-2 *:pointer-events-auto"
    >
      <div className="flex flex-wrap items-center">
        {phase === "idle" && <Button onClick={onJoin}>Join call</Button>}
        {phase === "connecting" && (
          <p role="status" className="bg-white px-3 py-1">
            Joining the call…
          </p>
        )}
        {phase === "joined" && (
          <>
            <Button onClick={() => void call.setMic(!mic)}>
              {mic ? "Mute" : "Unmute"}
            </Button>
            <Button onClick={() => void call.setCamera(!camera)}>
              {camera ? "Stop camera" : "Start camera"}
            </Button>
            {silenced && (
              <Button tone="primary" onClick={() => call.enableSound()}>
                Turn sound on
              </Button>
            )}
            <Button onClick={() => call.leave()}>Leave call</Button>
          </>
        )}
      </div>
      {notice && (
        <p role="alert" className="bg-white px-3 py-1">
          {notice}
        </p>
      )}
      {phase === "joined" && (
        <ul className="flex max-w-full gap-2 overflow-x-auto pb-1 max-md:in-[main:has(#desk-editor)]:hidden">
          {people.map((person) => (
            <Tile key={person.userId} person={person} session={session} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Tile({ person, session }: { person: Person; session: WorldSession }) {
  const video = useRef<HTMLVideoElement>(null);
  const name = useStore(
    session.store,
    (state) => state.players[person.userId]?.username ?? "",
  );
  const track = person.video;
  useEffect(() => {
    const element = video.current;
    if (!track || !element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);
  return (
    <li
      data-call={name}
      className="pixel-edge relative grid h-24 w-32 shrink-0 animate-[fade-in_200ms] place-items-center overflow-hidden bg-ink text-white"
    >
      {track ? (
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          className={`size-full object-cover ${person.self ? "-scale-x-100" : ""}`}
        />
      ) : (
        <span className="px-2 text-sm">
          {person.inCall ? "Camera off" : "Not in the call"}
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 flex justify-between gap-1 bg-ink/70 px-1 text-sm">
        <span className="truncate">
          {person.self ? "You" : name || "Someone"}
        </span>
        {person.inCall && person.muted && <span>Muted</span>}
      </span>
    </li>
  );
}
