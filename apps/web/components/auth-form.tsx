"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { api, ApiError } from "@/lib/api/client";
import { refresh, safeNext, useSession } from "@/lib/session";
import { Button, Field, Panel, errorText } from "./ui";

const signInSchema = z.object({
  username: z.string().min(1, "Enter your username.").max(64),
  password: z.string().min(1, "Enter your password.").max(128),
});
const signUpSchema = z.object({
  username: z
    .string()
    .min(3, "Use at least 3 characters.")
    .max(64, "Use at most 64 characters."),
  password: z
    .string()
    .min(8, "Use at least 8 characters.")
    .max(128, "Use at most 128 characters."),
});
type Errors = { username?: string[]; password?: string[] };

const SERVER_ERRORS: Record<string, string> = {
  INVALID_CREDENTIALS: "That username and password do not match.",
  RATE_LIMITED: "Too many attempts. Wait a minute, then try again.",
};

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const signUp = mode === "signup";
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const router = useRouter();
  const queries = useQueryClient();
  const status = useSession((session) => session.status);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Someone with a valid session skips the form. If the check fails, the form still works.
    if (useSession.getState().status === "loading") refresh().catch(() => {});
  }, []);
  useEffect(() => {
    if (status === "in") router.replace(next);
  }, [status, next, router]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = (signUp ? signUpSchema : signInSchema).safeParse(form);
    setErrors(parsed.success ? {} : z.flattenError(parsed.error).fieldErrors);
    if (!parsed.success) return;
    setBusy(true);
    setFailure(null);
    try {
      const { username, password } = parsed.data;
      if (signUp) await api.signUp(username, password);
      queries.clear();
      await api.signIn(username, password);
    } catch (error) {
      setFailure(
        (error instanceof ApiError && SERVER_ERRORS[error.code]) ||
          errorText(error),
      );
      setBusy(false);
    }
  };

  const other = `${signUp ? "/signin" : "/signup"}?next=${encodeURIComponent(next)}`;
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 p-5">
      <Link href="/" className="font-display text-2xl font-semibold">
        Pixel Pals
      </Link>
      <Panel>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <h1 className="text-4xl">
            {signUp ? "Create an account" : "Sign in"}
          </h1>
          <Field
            label="Username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            error={errors.username?.[0]}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete={signUp ? "new-password" : "current-password"}
            hint={signUp ? "At least 8 characters" : undefined}
            error={errors.password?.[0]}
          />
          {failure && (
            <p role="alert" className="font-semibold text-danger">
              {failure}
            </p>
          )}
          <Button type="submit" tone="primary" disabled={busy}>
            {signUp ? "Create account" : "Sign in"}
          </Button>
          <p>
            {signUp ? "Already have an account? " : "New here? "}
            <Link
              href={other}
              className="font-semibold underline underline-offset-4"
            >
              {signUp ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </form>
      </Panel>
    </main>
  );
}
