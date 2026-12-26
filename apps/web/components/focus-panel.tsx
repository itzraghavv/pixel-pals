"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { useStore } from "zustand";
import { api } from "@/lib/api/client";
import { clock, duration, phaseAt, type FocusTimer } from "@/lib/world/focus";
import type { WorldSession } from "@/lib/world/session";
import { Button, ErrorNote } from "./ui";

export function FocusPanel({
  session,
  isOwner,
}: {
  session: WorldSession;
  isOwner: boolean;
}) {
  const timer = useStore(session.store, (state) => state.focus);
  const selfId = useStore(session.store, (state) => state.selfId);
  const connected = useStore(
    session.store,
    (state) => state.status === "connected",
  );
  const joined = Boolean(
    timer && selfId && timer.participants.includes(selfId),
  );
  return (
    <div className="h-full overflow-y-auto p-4">
      {timer ? (
        <section aria-label="Shared timer" className="grid gap-3">
          <Countdown timer={timer} />
          <p className="text-slate">
            {joined
              ? "Your focus time is being counted."
              : "Join to have your focus time counted."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              tone={joined ? "plain" : "primary"}
              disabled={!connected}
              onClick={() =>
                session.focusOn({ action: joined ? "leave" : "join" })
              }
            >
              {joined ? "Step out" : "Join in"}
            </Button>
            {(joined || isOwner) && (
              <Button
                disabled={!connected}
                onClick={() => session.focusOn({ action: "stop" })}
              >
                Stop timer
              </Button>
            )}
          </div>
        </section>
      ) : (
        <StartForm session={session} disabled={!connected} />
      )}
      <Standings
        spaceId={session.space.id}
        selfId={selfId}
        running={Boolean(timer)}
      />
    </div>
  );
}

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

function Countdown({ timer }: { timer: FocusTimer }) {
  const { name, remainingMs } = phaseAt(timer, useNow(500));
  return (
    <div
      className={`pixel-edge m-[3px] p-3 text-center ${name === "focus" ? "bg-butter" : "bg-grass"}`}
    >
      <p className="font-display text-lg">
        {name === "focus" ? "Focus" : "Break"}
      </p>
      <p role="timer" className="font-display text-5xl tabular-nums">
        {clock(remainingMs)}
      </p>
    </div>
  );
}

function StartForm({
  session,
  disabled,
}: {
  session: WorldSession;
  disabled: boolean;
}) {
  const start = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    session.focusOn({
      action: "start",
      focusMinutes: Number(data.get("focus")),
      breakMinutes: Number(data.get("break")),
    });
  };
  const field = (name: string, label: string, value: number, max: number) => (
    <label className="grid gap-1 font-semibold">
      {label}
      <input
        name={name}
        type="number"
        required
        min={1}
        max={max}
        defaultValue={value}
        className="w-full border-3 border-ink px-3 py-2 font-normal"
      />
    </label>
  );
  return (
    <form onSubmit={start} className="grid gap-3">
      <p>Start a timer everyone here can join.</p>
      <div className="grid grid-cols-2 gap-3">
        {field("focus", "Focus minutes", 25, 120)}
        {field("break", "Break minutes", 5, 60)}
      </div>
      <Button type="submit" tone="primary" disabled={disabled}>
        Start focusing
      </Button>
    </form>
  );
}

function Standings({
  spaceId,
  selfId,
  running,
}: {
  spaceId: string;
  selfId: string | null;
  running: boolean;
}) {
  // The server records focus time every few seconds, so poll while it runs.
  const stats = useQuery({
    queryKey: ["focus", spaceId],
    queryFn: () => api.focus(spaceId),
    refetchOnMount: "always",
    refetchInterval: running ? 15_000 : false,
  });
  const { refetch } = stats;
  useEffect(() => {
    if (!running) return;
    // The last seconds are saved just after the timer stops.
    return () => void setTimeout(refetch, 1500);
  }, [running, refetch]);
  if (stats.error)
    return <ErrorNote error={stats.error} onRetry={() => stats.refetch()} />;
  if (!stats.data) return null;
  const { me, leaderboard } = stats.data;
  return (
    <section className="mt-6 grid gap-2 border-t-3 border-ink pt-4">
      <h2 className="text-2xl">This week here</h2>
      {leaderboard.length ? (
        <ol aria-label="Leaderboard">
          {leaderboard.map((row, index) => (
            <li
              key={row.userId}
              className={`flex gap-3 px-2 py-1 ${row.userId === selfId ? "bg-floor font-semibold" : ""}`}
            >
              <span>{index + 1}.</span>
              <span className="min-w-0 flex-1 truncate">{row.username}</span>
              <span className="tabular-nums">{duration(row.seconds)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-slate">No focus time recorded yet this week.</p>
      )}
      <p className="text-slate">
        You: {duration(me.todaySeconds)} today, {me.streakDays}-day streak.
      </p>
    </section>
  );
}
