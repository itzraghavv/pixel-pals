"use client";

import { memo, useEffect, useRef, type FormEvent } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { HOST_ID, messageParts } from "@/lib/links";
import type { ChatMessage } from "@/lib/world/realtime";
import type { WorldSession } from "@/lib/world/session";
import { Button } from "./ui";

type Props = {
  session: WorldSession;
  recipient: string;
  onRecipient: (recipient: string) => void;
  /** Kept by the parent, so it survives a look at another tab. */
  draft: string;
  onDraft: (draft: string) => void;
};

/** recipient is "space", "nearby" or a user ID. */
export function ChatPanel({
  session,
  recipient,
  onRecipient,
  draft,
  onDraft,
}: Props) {
  const { messages, selfId, status, notice, nearby } = useStore(
    session.store,
    useShallow((state) => ({
      messages: state.messages,
      selfId: state.selfId,
      status: state.status,
      notice: state.notice,
      nearby: state.nearby.length,
    })),
  );
  // Names only: positions change with every step, and must not redraw the messages.
  const names = useStore(
    session.store,
    useShallow((state) =>
      Object.fromEntries(
        Object.values(state.players).map((p) => [p.userId, p.username]),
      ),
    ),
  );
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const others = Object.entries(names).filter(([id]) => id !== selfId);
  const isPerson = recipient !== "space" && recipient !== "nearby";
  const gone = isPerson && !names[recipient];
  const newest = messages.at(-1)?.id;

  useEffect(() => {
    // Stay at the newest message unless the reader has scrolled up.
    if (atEnd.current) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [newest]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || gone) return;
    atEnd.current = true;
    const sent = isPerson
      ? session.say(draft, "direct", recipient)
      : session.say(draft, recipient as "space" | "nearby");
    if (sent) onDraft("");
  };
  const nameOf = (id?: string) => (id && names[id]) || "someone";

  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)_auto]">
      <div
        ref={log}
        role="log"
        aria-label="Messages"
        tabIndex={0}
        onScroll={({ currentTarget: el }) => {
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="overflow-y-auto px-4 py-3 -outline-offset-3"
      >
        {messages.length === 0 && (
          <p className="text-slate">No messages yet. Say hello.</p>
        )}
        <ol className="grid gap-3">
          {messages.map((message) => (
            <li key={message.id}>
              <Message
                message={message}
                isSelf={message.userId === selfId}
                toName={nameOf(message.to)}
              />
            </li>
          ))}
        </ol>
      </div>
      <form
        onSubmit={submit}
        className="grid gap-2 border-t-3 border-ink bg-floor p-3"
      >
        {notice && (
          <p role="alert" className="text-sm font-semibold">
            {notice}
          </p>
        )}
        <label className="flex items-center gap-2">
          To
          <select
            value={recipient}
            onChange={(event) => onRecipient(event.target.value)}
            className="min-w-0 flex-1 border-2 border-ink bg-white px-2 py-1"
          >
            <option value="space">Everyone in the space</option>
            <option value="nearby">People nearby ({nearby})</option>
            {others.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            {gone && <option value={recipient}>Left the space</option>}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <textarea
            aria-label="Message"
            rows={2}
            maxLength={500}
            value={draft}
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
              if (event.key === "Escape") event.currentTarget.blur();
            }}
            className="min-w-0 flex-1 resize-none border-2 border-ink bg-white px-2 py-1"
          />
          <Button
            type="submit"
            tone="primary"
            disabled={status !== "connected" || !draft.trim() || gone}
          >
            Send
          </Button>
        </div>
        {recipient !== "space" && (
          <p className="text-sm">
            These messages disappear when you leave the space.
          </p>
        )}
      </form>
    </div>
  );
}

const Message = memo(function Message({
  message,
  isSelf,
  toName,
}: {
  message: ChatMessage;
  isSelf: boolean;
  toName: string;
}) {
  const scope =
    message.channel === "nearby"
      ? "nearby"
      : message.channel === "direct"
        ? isSelf
          ? `to ${toName}`
          : "only to you"
        : null;
  return (
    <article>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold wrap-anywhere">
          {isSelf ? "You" : message.username}
        </span>
        {message.userId === HOST_ID && (
          <span className="bg-butter px-1.5 text-sm">AI</span>
        )}
        {scope && <span className="bg-butter px-1.5 text-sm">{scope}</span>}
        <time dateTime={message.ts} className="text-sm text-slate">
          {new Date(message.ts).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })}
        </time>
      </p>
      <p className="whitespace-pre-wrap wrap-anywhere">
        {messageParts(message).map((part, index) =>
          part.href ? (
            <a
              key={index}
              href={part.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="underline underline-offset-2"
            >
              {part.text}
            </a>
          ) : (
            part.text
          ),
        )}
      </p>
    </article>
  );
});
