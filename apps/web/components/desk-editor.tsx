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
  const people = desk.users.map((id) => players[id]?.username).filter(Boolean);
  return (
    <section
      aria-label="Desk editor"
      // Keys used in here must not walk the avatar away from the desk.
      onKeyDown={(event) => event.stopPropagation()}
      className="absolute inset-0 grid grid-rows-[auto_minmax(0,1fr)] bg-white"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b-3 border-ink px-3 py-1">
        <p className="mr-auto">At this desk: {people.join(", ")}</p>
        <label className="flex items-center gap-2">
          Language
          <select
            value={language}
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
            onClick={() =>
              removing ? session.removeDesk(desk.id) : setRemoving(true)
            }
          >
            {removing ? "Delete desk and code" : "Remove desk"}
          </Button>
        )}
        <Button onClick={onClose}>Close</Button>
      </div>
      <Code desk={desk.doc} language={language} />
    </section>
  );
}

function Code({ desk, language }: { desk: Desk; language: Language }) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [highlight] = useState(() => new Compartment());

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
  }, [desk, highlight]);

  useEffect(() => {
    view.current?.dispatch({
      effects: highlight.reconfigure(HIGHLIGHT[language]()),
    });
  }, [highlight, language]);

  return <div ref={parent} className="min-h-0 overflow-hidden" />;
}
