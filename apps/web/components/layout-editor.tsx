"use client";

import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type Element as CatalogueElement } from "@/lib/api/client";
import {
  canPlace,
  emptyHistory,
  placementAt,
  reduceLayout,
  type Layout,
  type Size,
} from "@/lib/editor/layout";
import type { EditorScene } from "@/lib/scenes/editor-scene";
import type { Point } from "@/lib/world/grid";
import { Button, ErrorNote, Loading } from "./ui";

type Tool =
  | { kind: "select" }
  | { kind: "place"; element: CatalogueElement }
  | { kind: "area"; area: string | null };
const AREAS = ["Area 1", "Area 2", "Area 3", "Area 4"];

type Props = {
  size: Size;
  initial?: Layout;
  withAreas?: boolean;
  saveLabel: string;
  saving: boolean;
  /** Rejects when saving failed, which keeps the changes marked as unsaved. */
  onSave: (layout: Layout) => Promise<unknown>;
  children?: ReactNode;
};

/** Edits elements and private areas locally; nothing is stored until onSave. */
export function LayoutEditor({
  size,
  initial,
  withAreas = false,
  saveLabel,
  saving,
  onSave,
  children,
}: Props) {
  const elements = useQuery({ queryKey: ["elements"], queryFn: api.elements });
  const [start] = useState(() => initial ?? emptyHistory().present);
  const [saved, setSaved] = useState(start);
  const reducer = useMemo(() => reduceLayout(size), [size]);
  const [history, dispatch] = useReducer(reducer, start, emptyHistory);
  const [tool, setTool] = useState<Tool>({ kind: "select" });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<EditorScene | null>(null);
  const stroke = useRef(0);
  const layout = history.present;
  const selected = layout.placements.find(
    (placement) => placement.key === selectedKey,
  );
  const dirty = layout !== saved;

  const save = () =>
    onSave(layout).then(
      () => setSaved(layout),
      () => {},
    );

  const hover = useEffectEvent((at: Point | null) => {
    if (tool.kind !== "place") return;
    sceneRef.current?.preview(
      tool.element,
      at,
      Boolean(at && canPlace(layout, size, tool.element, at)),
    );
  });
  const press = useEffectEvent((at: Point) => {
    if (tool.kind === "place")
      dispatch({ type: "place", element: tool.element, at });
    else if (tool.kind === "area")
      dispatch({
        type: "paint",
        at,
        area: tool.area,
        stroke: ++stroke.current,
      });
    else setSelectedKey(placementAt(layout, at)?.key ?? null);
  });
  const drag = useEffectEvent((at: Point) => {
    if (tool.kind === "area")
      dispatch({ type: "paint", at, area: tool.area, stroke: stroke.current });
  });

  useEffect(() => {
    let unmount: (() => void) | undefined;
    let cancelled = false;
    void Promise.all([
      import("@/lib/scenes/editor-scene"),
      import("@/lib/scenes/tile-scene"),
    ]).then(([{ EditorScene }, { mountGame }]) => {
      if (cancelled || !stage.current) return;
      const scene = new EditorScene(size, start);
      scene.pointer.on("hover", (at) => hover(at));
      scene.pointer.on("press", (at) => press(at));
      scene.pointer.on("drag", (at) => drag(at));
      sceneRef.current = scene;
      unmount = mountGame(stage.current, scene);
    });
    return () => {
      cancelled = true;
      sceneRef.current = null;
      unmount?.();
    };
  }, [size, start]);

  useEffect(() => sceneRef.current?.show(layout), [layout]);
  useEffect(() => {
    sceneRef.current?.preview(null, null, false);
    if (tool.kind === "select") sceneRef.current?.select(selected);
  }, [tool, selected, layout]);

  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("input, textarea, select, dialog")
    )
      return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const pan = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (command && key === "z")
      dispatch({ type: event.shiftKey ? "redo" : "undo" });
    else if (command && key === "y") dispatch({ type: "redo" });
    else if (
      (key === "delete" || key === "backspace") &&
      selected &&
      tool.kind === "select"
    )
      dispatch({ type: "remove", key: selected.key });
    else if (key === "escape") setTool({ kind: "select" });
    else if (pan && !command) sceneRef.current?.pan(pan[0]!, pan[1]!);
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => shortcut(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const leave = () => window.confirm("Leave without saving your changes?");
    // Next.js follows links and Back without unloading the page. This runs before its handlers.
    const follow = (event: MouseEvent) => {
      const link = event.target instanceof Element && event.target.closest("a");
      const elsewhere =
        event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0;
      if (!link || elsewhere || leave()) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // Back can only be stopped in browsers with the Navigation API.
    const back = (event: NavigateEvent) => {
      if (event.navigationType !== "traverse" || !event.cancelable) return;
      if (!leave()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", follow, true);
    window.navigation?.addEventListener("navigate", back);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", follow, true);
      window.navigation?.removeEventListener("navigate", back);
    };
  }, [dirty]);

  const option =
    "border-3 border-transparent bg-white p-2 hover:border-slate aria-pressed:border-ink aria-pressed:bg-butter";
  return (
    <div className="grid min-h-0 grid-rows-[minmax(0,1fr)_minmax(0,45dvh)] md:grid-cols-[minmax(0,1fr)_21rem] md:grid-rows-1">
      <div
        ref={stage}
        role="img"
        aria-label="Layout. Choose an element, then click a tile to place it. Arrow keys move the view."
        onDragOver={(event) => {
          if (tool.kind !== "place") return;
          event.preventDefault();
          hover(sceneRef.current?.tileAt(event.clientX, event.clientY) ?? null);
        }}
        onDrop={(event) => {
          event.preventDefault();
          const at = sceneRef.current?.tileAt(event.clientX, event.clientY);
          if (at) press(at);
        }}
        className="relative min-h-0 min-w-0 overflow-hidden bg-ink [&_canvas]:block [&_canvas]:touch-none"
      />
      <aside className="grid min-h-0 content-start gap-5 overflow-y-auto border-t-3 border-ink bg-floor p-4 md:border-t-0 md:border-l-3">
        {children}
        <div className="flex flex-wrap items-center gap-1">
          <Button tone="primary" disabled={saving || !dirty} onClick={save}>
            {saveLabel}
          </Button>
          <Button
            disabled={!history.past.length}
            onClick={() => dispatch({ type: "undo" })}
          >
            Undo
          </Button>
          <Button
            disabled={!history.future.length}
            onClick={() => dispatch({ type: "redo" })}
          >
            Redo
          </Button>
        </div>
        <section className="grid gap-2">
          <button
            type="button"
            aria-pressed={tool.kind === "select"}
            onClick={() => setTool({ kind: "select" })}
            className={`${option} text-left font-semibold`}
          >
            Select and delete
          </button>
          {tool.kind === "select" && (
            <div className="flex items-center gap-3">
              <Button
                tone="danger"
                disabled={!selected}
                onClick={() =>
                  selected && dispatch({ type: "remove", key: selected.key })
                }
              >
                Delete element
              </Button>
              {!selected && (
                <p className="text-sm">Click an element to select it.</p>
              )}
            </div>
          )}
        </section>
        <section className="grid gap-2">
          <h2 className="text-xl">Elements</h2>
          <p className="text-sm">
            Click or drag one onto the map. Outlined ones block movement.
          </p>
          {elements.isPending && <Loading>Loading elements</Loading>}
          <ErrorNote
            error={elements.error}
            onRetry={() => void elements.refetch()}
          />
          {elements.data?.length === 0 && (
            <p>The catalogue has no elements yet.</p>
          )}
          <ul className="grid grid-cols-4 gap-1.5">
            {elements.data?.map((element) => (
              <li key={element.id}>
                <button
                  type="button"
                  draggable
                  aria-pressed={
                    tool.kind === "place" && tool.element.id === element.id
                  }
                  aria-label={elementLabel(element)}
                  title={elementLabel(element)}
                  onClick={() => setTool({ kind: "place", element })}
                  onDragStart={() => setTool({ kind: "place", element })}
                  className={`${option} grid aspect-square w-full place-items-center ${element.static ? "outline-2 -outline-offset-2 outline-slate" : ""}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled */}
                  <img
                    crossOrigin="anonymous" // The map asks for the same picture this way.
                    src={element.imageUrl}
                    alt=""
                    draggable={false}
                    className="max-h-full max-w-full"
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
        {withAreas && (
          <section className="grid gap-2">
            <h2 className="text-xl">Private areas</h2>
            <p className="text-sm">
              People in the same area count as nearby each other, and nobody
              outside does. Drag to paint.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[...AREAS, null].map((area) => (
                <button
                  key={area ?? "erase"}
                  type="button"
                  aria-pressed={tool.kind === "area" && tool.area === area}
                  onClick={() => setTool({ kind: "area", area })}
                  className={option}
                >
                  {area ?? "Erase"}
                </button>
              ))}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}

/** Elements have no name in the catalogue, so describe bundled ones by file and the rest by size. */
export function elementLabel(element: CatalogueElement): string {
  const name = element.imageUrl.match(/\/assets\/elements\/(\w+)\.png$/)?.[1];
  const size = `${element.width} by ${element.height} tiles`;
  return name
    ? `${name[0]!.toUpperCase()}${name.slice(1)}, ${size}`
    : `Element, ${size}`;
}
