"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";

const TONES = {
  primary: "bg-butter hover:bg-[#ffdc80]",
  plain: "bg-white hover:bg-pond",
  danger: "bg-danger text-white hover:bg-[#8c2020]",
};
const BUTTON =
  "pixel-edge m-[3px] inline-flex min-h-10 items-center justify-center gap-2 px-4 py-1.5 font-display text-lg font-medium " +
  "active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-55";

type Tone = keyof typeof TONES;

export function Button({
  tone = "plain",
  className = "",
  ...props
}: ComponentProps<"button"> & { tone?: Tone }) {
  return (
    <button
      type="button"
      className={`${BUTTON} ${TONES[tone]} ${className}`}
      {...props}
    />
  );
}

export function ButtonLink({
  tone = "plain",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { tone?: Tone }) {
  return (
    <Link className={`${BUTTON} ${TONES[tone]} ${className}`} {...props} />
  );
}

export function Panel({ className = "", ...props }: ComponentProps<"section">) {
  return (
    <section className={`pixel-edge bg-white p-6 ${className}`} {...props} />
  );
}

export function Field({
  label,
  hint,
  error,
  ...props
}: ComponentProps<"input"> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={hint || error ? `${id}-note` : undefined}
        className="w-full border-3 border-ink bg-white px-3 py-2 aria-invalid:border-danger"
        {...props}
      />
      {(error || hint) && (
        <p
          id={`${id}-note`}
          className={`text-sm ${error ? "font-semibold text-danger" : "text-slate"}`}
        >
          {error || hint}
        </p>
      )}
    </div>
  );
}

export function ErrorNote({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  if (!error) return null;
  return (
    <div role="alert" className="border-l-6 border-danger bg-white px-4 py-3">
      <p>{errorText(error)}</p>
      {onRetry && (
        <Button className="mt-2" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function errorText(error: unknown): string {
  // fetch reports an unreachable server as a TypeError with a browser-specific message.
  if (error instanceof TypeError)
    return "The server could not be reached. Check your connection and try again.";
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}

export function Loading({ children = "Loading" }: { children?: ReactNode }) {
  return (
    <p role="status" className="py-10 text-center font-display text-xl">
      {children}…
    </p>
  );
}

export function Dialog({
  title,
  open,
  onClose,
  busy = false,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  /** Keeps the dialog open, whichever way it is dismissed, while an action it started is running. */
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open) dialog?.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      closedby={busy ? "none" : "any"}
      onCancel={(event) => busy && event.preventDefault()}
      onClose={onClose}
      className="pixel-edge w-[min(36rem,calc(100vw-2rem))] bg-white p-6 text-left text-base text-ink"
    >
      {open && (
        <div className="grid gap-5">
          <h2 id={titleId} className="pr-12 text-3xl wrap-anywhere">
            {title}
          </h2>
          {children}
          {/* Last, so that the dialog's own content gets the focus when it opens. */}
          <Button
            aria-label="Close"
            className="absolute top-5 right-5 size-10 px-0!"
            disabled={busy}
            onClick={onClose}
          >
            <svg
              aria-hidden
              viewBox="0 0 8 8"
              className="size-4"
              shapeRendering="crispEdges"
            >
              <path
                d="m1 1 6 6m0-6-6 6"
                stroke="currentColor"
                strokeWidth="1.5"
              />
            </svg>
          </Button>
        </div>
      )}
    </dialog>
  );
}
