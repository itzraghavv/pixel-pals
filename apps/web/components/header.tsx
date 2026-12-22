"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api/client";
import { useMe } from "./auth-gate";
import { AvatarImage } from "./avatar";
import { Button, errorText } from "./ui";

export function Header() {
  const { data: me } = useMe();
  const queries = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const signOut = async () => {
    try {
      await api.signOut();
      queries.clear();
    } catch (reason) {
      setError(errorText(reason));
    }
  };
  return (
    <header className="border-b-3 border-ink bg-white">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-5 sm:gap-x-6 py-2"
      >
        <Link
          href="/dashboard"
          className="mr-auto shrink-0 font-display text-2xl font-semibold"
        >
          Pixel Pals
        </Link>
        {me?.role === "admin" && (
          <Link href="/admin" className="underline-offset-4 hover:underline">
            Catalogue
          </Link>
        )}
        <Link href="/pal" className="underline-offset-4 hover:underline">
          My pal
        </Link>
        <Link
          href="/onboarding/avatar"
          className="flex min-w-0 items-center gap-2 underline-offset-4 hover:underline"
        >
          {me?.avatar && <AvatarImage url={me.avatar.imageUrl} size={24} />}
          <span className="max-w-24 truncate sm:max-w-60">
            {me?.username}
            <span className="sr-only">, change avatar</span>
          </span>
        </Link>
        <Button onClick={signOut}>Sign out</Button>
        {error && <p role="alert">{error}</p>}
      </nav>
    </header>
  );
}
