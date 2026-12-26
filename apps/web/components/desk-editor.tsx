"use client";

import { indentWithTab } from "@codemirror/commands";
import { go } from "@codemirror/lang-go";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { basicSetup, EditorView } from "codemirror";
import { useEffect, useRef, useState } from "react";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import * as Y from "yjs";
import { useStore } from "zustand";
import {
  DESK_LIMIT,
  LANGUAGES,
  type Desk,
  type Language,
} from "@/lib/world/desk";
import type { WorldSession } from "@/lib/world/session";
import { Button } from "./ui";

const HIGHLIGHT: Record<Language, () => Extension> = {
  javascript: () => javascript({ typescript: true }),
  python,
  go,
};

export function DeskEditor({
  session,
  isOwner,
  onClose,
}: {
  session: WorldSession;
  isOwner: boolean;
  onClose: () => void;
}) {
  const desk = useStore(session.store, (state) => state.desk)!;
  const players = useStore(session.store, (state) => state.players);
  const [removing, setRemoving] = useState(false);
  const [language, setLanguage] = useState(() => desk.doc.language);
  useEffect(
    () => desk.doc.onLanguage(() => setLanguage(desk.doc.language)),
    [desk.doc],
  );
  const connected = useStore(
    session.store,
    (state) => state.status === "connected",
  );
  const people = desk.users.map((id) => players[id]?.username).filter(Boolean);
  return (
    <section
      id="desk-editor"
      aria-label="Desk editor"
      // Keys used in here must not walk the avatar away from the desk.
      onKeyDown={(event) => event.stopPropagation()}
      // Starts below the call, so that muting never means closing the editor.
      className="absolute inset-x-0 top-(--call-height,0px) bottom-0 grid grid-rows-[auto_minmax(0,1fr)] bg-white"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b-3 border-ink px-3 py-1">
        <p role="status" className="mr-auto">
          {connected
            ? `At this desk: ${people.join(", ")}`
            : "Connection lost. You can type again once you are back."}
        </p>
        <label className="flex items-center gap-2">
          Language
          <select
            value={language}
            disabled={!connected}
            onChange={(event) =>
              desk.doc.setLanguage(event.target.value as Language)
            }
            className="border-3 border-ink bg-white px-2 py-1"
          >
            {Object.entries(LANGUAGES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {isOwner && (
          <Button
            tone={removing ? "danger" : "plain"}
            disabled={!connected}
            onClick={() =>
              removing ? session.removeDesk(desk.id) : setRemoving(true)
            }
          >
            {removing ? "Delete desk and code" : "Remove desk"}
          </Button>
        )}
        <Button onClick={onClose}>Close</Button>
      </div>
      <Code desk={desk.doc} language={language} locked={!connected} />
    </section>
  );
}

function Code({
  desk,
  language,
  locked,
}: {
  desk: Desk;
  language: Language;
  /** Typing now would be lost, because nothing can be sent. */
  locked: boolean;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [highlight] = useState(() => new Compartment());
  const [lock] = useState(() => new Compartment());

  useEffect(() => {
    const undoManager = new Y.UndoManager(desk.text);
    const editor = new EditorView({
      parent: parent.current!,
      state: EditorState.create({
        doc: desk.text.toString(),
        extensions: [
          keymap.of([...yUndoManagerKeymap, indentWithTab]),
          basicSetup,
          highlight.of([]),
          lock.of([]),
          yCollab(desk.text, desk.awareness, { undoManager }),
          // Only what you type is limited; other people's edits always apply.
          EditorState.changeFilter.of(
            (tr) => !(tr.isUserEvent("input") && tr.newDoc.length > DESK_LIMIT),
          ),
          EditorView.contentAttributes.of({ "aria-label": "Shared code" }),
          EditorView.theme({
            "&": { height: "100%", fontSize: "14px" },
            ".cm-scroller": { overflow: "auto" },
          }),
        ],
      }),
    });
    view.current = editor;
    editor.focus();
    return () => {
      view.current = null;
      editor.destroy();
      undoManager.destroy();
    };
  }, [desk, highlight, lock]);

  useEffect(() => {
    view.current?.dispatch({
      effects: highlight.reconfigure(HIGHLIGHT[language]()),
    });
  }, [highlight, language]);

  useEffect(() => {
    view.current?.dispatch({
      effects: lock.reconfigure([
        EditorState.readOnly.of(locked),
        EditorView.editable.of(!locked),
      ]),
    });
  }, [lock, locked]);

  return <div ref={parent} className="min-h-0 overflow-hidden" />;
}
