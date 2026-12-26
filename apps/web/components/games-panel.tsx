"use client";

import { useEffect, useState } from "react";
import { useStore } from "zustand";
import {
  markOf,
  secondsAsIt,
  secondsLeft,
  withinReach,
  type Games,
} from "@/lib/world/games";
import type { WorldSession } from "@/lib/world/session";
import { Button } from "./ui";
import { useNames } from "./use-names";

type Station = Games["stations"][number];
type Shared = {
  session: WorldSession;
  selfId: string;
  name: (userId: string) => string;
  disabled: boolean;
};

const TITLES = { tictactoe: "Tic-tac-toe table", quiz: "Quiz corner" };

export function GamesPanel({
  session,
  isOwner,
}: {
  session: WorldSession;
  isOwner: boolean;
}) {
  const games = useStore(session.store, (state) => state.games);
  // Names only: positions change with every step, and must not redraw the games.
  const names = useNames(session);
  const selfId = useStore(session.store, (state) => state.selfId);
  const connected = useStore(
    session.store,
    (state) => state.status === "connected",
  );
  const notice = useStore(session.store, (state) => state.gameNotice);
  if (!selfId || !names[selfId]) return null;
  const shared: Shared = {
    session,
    selfId,
    name: (userId) =>
      userId === selfId ? "You" : (names[userId] ?? "Someone"),
    disabled: !connected,
  };
  const ownsTable = games?.stations.some((s) => s.ownerId === selfId);
  return (
    <div className="grid h-full content-start gap-4 overflow-y-auto p-4">
      {notice && (
        <p role="alert" className="bg-butter px-3 py-2">
          {notice}
        </p>
      )}
      <TagCard {...shared} tag={games?.tag ?? null} />
      {games?.stations.map((station) => (
        <StationCard
          key={station.id}
          {...shared}
          station={station}
          removable={isOwner || station.ownerId === selfId}
        />
      ))}
      <section className="grid gap-2 border-t-3 border-ink pt-4">
        <h2 className="text-2xl">Set up where you stand</h2>
        <div className="flex flex-wrap gap-2">
          {(["tictactoe", "quiz"] as const).map((game) => (
            <Button
              key={game}
              disabled={!connected || ownsTable}
              onClick={() => session.play({ action: "place", game })}
            >
              {TITLES[game]}
            </Button>
          ))}
        </div>
        <p className="text-slate">
          One table each, four to a space. Tables cannot touch or go in private
          areas.
        </p>
      </section>
    </div>
  );
}

/** The current time, refreshed while something is counting down. */
function useNow(endsAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);
  return now;
}

const winnersText = (winners: string[], name: Shared["name"]) => {
  if (!winners.length) return "Nobody won.";
  const names = winners.map(name);
  if (names.length === 1)
    return `${names[0]} ${names[0] === "You" ? "win" : "wins"}.`;
  return `${names.join(" and ")} tie.`;
};

function TagCard({
  session,
  selfId,
  name,
  disabled,
  tag,
}: Shared & { tag: Games["tag"] }) {
  const now = useNow(tag?.endsAt ?? null);
  const left = tag?.endsAt ? secondsLeft(tag.endsAt, now) : null;
  const joined = Boolean(tag?.players.includes(selfId));
  const act = (action: "sit" | "leave" | "start") =>
    session.play({ action, game: "tag" });
  return (
    <section aria-label="Tag" className="grid gap-2">
      <h2 className="text-2xl">Tag</h2>
      {!tag && (
        <p className="text-slate">
          Touch someone to make them it. Whoever is it for the least time wins.
        </p>
      )}
      {tag?.status === "playing" && (
        <p role="status" className="pixel-edge m-[3px] bg-butter p-2">
          {tag.it === selfId ? "You are it!" : `${name(tag.it ?? "")} is it.`}{" "}
          {left}s left
        </p>
      )}
      {tag?.status === "done" && (
        <p role="status">{winnersText(tag.winners, name)}</p>
      )}
      {tag && (
        <ul>
          {tag.players.map((id) => (
            <li key={id} className="flex gap-3">
              <span className="min-w-0 flex-1 truncate">{name(id)}</span>
              {tag.status !== "waiting" && (
                <span className="tabular-nums">
                  {Math.round(secondsAsIt(tag, id, now))}s as it
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {(!tag || tag.status === "done") && (
          <Button disabled={disabled} onClick={() => act("sit")}>
            {tag ? "New round" : "Play tag"}
          </Button>
        )}
        {tag?.status === "waiting" && !joined && (
          <Button disabled={disabled} onClick={() => act("sit")}>
            Join tag
          </Button>
        )}
        {tag?.status === "waiting" && joined && (
          <Button
            tone="primary"
            disabled={disabled || tag.players.length < 2}
            onClick={() => act("start")}
          >
            Start tag
          </Button>
        )}
        {joined && tag?.status !== "done" && (
          <Button disabled={disabled} onClick={() => act("leave")}>
            Leave tag
          </Button>
        )}
      </div>
    </section>
  );
}

function StationCard(props: Shared & { station: Station; removable: boolean }) {
  const { session, selfId, name, disabled, station, removable } = props;
  const now = useNow(station.endsAt);
  const left = station.endsAt ? secondsLeft(station.endsAt, now) : null;
  const { id, kind, players, status } = station;
  const seated = players.includes(selfId);
  const near = useStore(session.store, ({ players }) => {
    const self = players[selfId];
    return !!self && withinReach(self, station);
  });
  const full = kind === "tictactoe" && players.length >= 2;
  return (
    <section
      aria-label={TITLES[kind]}
      data-tile={`${station.x},${station.y}`}
      className="grid gap-2 border-t-3 border-ink pt-4"
    >
      <h2 className="text-2xl">{TITLES[kind]}</h2>
      <p className="text-slate">
        {players.length
          ? players
              .map((p) =>
                kind === "tictactoe"
                  ? `${name(p)} (${markOf(station, p)})`
                  : name(p),
              )
              .join(", ")
          : "Nobody is seated."}
      </p>
      {kind === "tictactoe" ? (
        <Board {...props} left={left} />
      ) : (
        <Quiz {...props} left={left} />
      )}
      <div className="flex flex-wrap gap-2">
        {!seated && !full && near && (
          <Button
            disabled={disabled}
            onClick={() => session.play({ action: "sit", id })}
          >
            {kind === "quiz" ? "Join quiz" : "Sit down"}
          </Button>
        )}
        {!seated && !near && (
          <Button onClick={() => session.walkTo(station)}>Walk there</Button>
        )}
        {seated &&
          kind === "quiz" &&
          (status === "waiting" || status === "done") && (
            <Button
              tone="primary"
              disabled={disabled}
              onClick={() => session.play({ action: "start", id })}
            >
              {status === "done" ? "Play again" : "Start quiz"}
            </Button>
          )}
        {kind === "tictactoe" && status === "done" && seated && full && (
          <Button
            tone="primary"
            disabled={disabled}
            onClick={() => session.play({ action: "start", id })}
          >
            Play again
          </Button>
        )}
        {seated && (
          <Button
            disabled={disabled}
            onClick={() => session.play({ action: "leave", id })}
          >
            Stand up
          </Button>
        )}
        {removable && (
          <Button
            disabled={disabled}
            onClick={() => session.play({ action: "remove", id })}
          >
            Remove
          </Button>
        )}
      </div>
    </section>
  );
}

function Board({
  session,
  selfId,
  name,
  disabled,
  station,
  left,
}: Shared & { station: Station; left: number | null }) {
  const { board, status, turn, id } = station;
  if (!board)
    return <p>Waiting for a second player. Stay close to the table.</p>;
  const mine = status === "playing" && turn === selfId;
  return (
    <>
      <p role="status">
        {status === "done"
          ? station.winners.length
            ? winnersText(station.winners, name)
            : "A draw."
          : `${mine ? "Your" : `${name(turn ?? "")}'s`} turn, ${left}s`}
      </p>
      <div className="grid w-44 grid-cols-3 gap-1">
        {board.map((owner, cell) => {
          const mark = owner ? markOf(station, owner) : "";
          return (
            <button
              key={cell}
              type="button"
              aria-label={`Square ${cell + 1}${mark ? `, ${mark}` : ""}`}
              disabled={disabled || !mine || Boolean(owner)}
              onClick={() => session.play({ action: "mark", id, cell })}
              className="aspect-square border-3 border-ink bg-white font-display text-3xl enabled:hover:bg-butter"
            >
              {mark}
            </button>
          );
        })}
      </div>
    </>
  );
}

function Quiz({
  session,
  selfId,
  name,
  disabled,
  station,
  left,
}: Shared & { station: Station; left: number | null }) {
  const { question, status, id, correct, answered = [] } = station;
  // The server never echoes answers, so remember which one was picked here.
  const [picked, setPicked] = useState<{ number: number; choice: number }>();
  const seated = station.players.includes(selfId);
  const scores = Object.entries(station.scores ?? {}).sort(
    (a, b) => b[1] - a[1],
  );
  const canAnswer =
    seated && status === "playing" && !answered.includes(selfId);
  return (
    <>
      {status === "waiting" && <p>Five questions, fifteen seconds each.</p>}
      {status === "done" && (
        <p role="status">{winnersText(station.winners, name)}</p>
      )}
      {question && status !== "done" && (
        <>
          <p role="status" className="font-semibold">
            {question.number}/{question.of}: {question.text}
            {status === "playing" && ` (${left}s)`}
          </p>
          <div className="grid gap-1">
            {question.choices.map((choice, index) => (
              <button
                key={choice}
                type="button"
                disabled={disabled || !canAnswer}
                aria-pressed={
                  answered.includes(selfId) &&
                  picked?.number === question.number &&
                  picked.choice === index
                }
                onClick={() => {
                  setPicked({ number: question.number, choice: index });
                  session.play({ action: "answer", id, choice: index });
                }}
                className={`border-3 border-ink px-3 py-1 text-left enabled:hover:bg-butter aria-pressed:bg-butter ${correct === index ? "bg-grass!" : "bg-white"}`}
              >
                {choice}
                {correct === index && <span className="sr-only"> (right)</span>}
              </button>
            ))}
          </div>
        </>
      )}
      {scores.length > 0 && (
        <ol aria-label="Scores">
          {scores.map(([player, score]) => (
            <li key={player} className="flex gap-3">
              <span className="min-w-0 flex-1 truncate">{name(player)}</span>
              <span className="tabular-nums">{score}</span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
