"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useMe } from "@/components/auth-gate";
import { AvatarImage } from "@/components/avatar";
import { Button, ButtonLink, ErrorNote, Loading, Panel } from "@/components/ui";
import { api } from "@/lib/api/client";
import { safeNext } from "@/lib/session";

function AvatarPicker() {
  const next = safeNext(useSearchParams().get("next"));
  const router = useRouter();
  const queries = useQueryClient();
  const { data: me } = useMe();
  const avatars = useQuery({ queryKey: ["avatars"], queryFn: api.avatars });
  const [choice, setChoice] = useState<string | null>(null);
  // A deleted avatar stays on the people who use it, but cannot be chosen again.
  const wanted = choice ?? me?.avatar?.id;
  const selected = avatars.data?.find(({ id }) => id === wanted)?.id;
  const save = useMutation({
    mutationFn: (id: string) => api.setAvatar(id),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ["me"] });
      router.replace(next);
    },
  });

  return (
    <main className="mx-auto grid min-h-dvh max-w-3xl content-center p-5">
      <Panel>
        <form
          className="grid gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (selected) save.mutate(selected);
          }}
        >
          <div>
            <h1 className="text-4xl">Choose your avatar</h1>
            <p className="mt-2">This is how people see you in every space.</p>
          </div>
          {avatars.isPending && <Loading>Loading avatars</Loading>}
          <ErrorNote
            error={avatars.error}
            onRetry={() => void avatars.refetch()}
          />
          {avatars.data?.length === 0 &&
            (me?.role === "admin" ? (
              <div className="grid justify-items-start gap-3">
                <p>There are no avatars yet. Add the first one.</p>
                <ButtonLink href="/admin">Open the catalogue</ButtonLink>
              </div>
            ) : (
              <p>
                There are no avatars yet. An administrator can add them to the
                catalogue.
              </p>
            ))}
          <fieldset className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3">
            <legend className="sr-only">Avatar</legend>
            {avatars.data?.map((avatar) => (
              <label
                key={avatar.id}
                className="grid cursor-pointer content-start justify-items-center gap-2 border-3 border-transparent bg-floor p-3 hover:border-slate has-checked:border-ink has-checked:bg-butter has-focus-visible:outline-3 has-focus-visible:outline-offset-4"
              >
                <input
                  type="radio"
                  name="avatar"
                  className="sr-only"
                  checked={selected === avatar.id}
                  onChange={() => setChoice(avatar.id)}
                />
                <AvatarImage url={avatar.imageUrl} size={64} />
                <span className="w-full text-center font-display text-lg wrap-anywhere">
                  {avatar.name}
                </span>
              </label>
            ))}
          </fieldset>
          <ErrorNote error={save.error} />
          <Button
            type="submit"
            tone="primary"
            disabled={!selected || save.isPending}
            className="justify-self-start"
          >
            Save avatar
          </Button>
        </form>
      </Panel>
    </main>
  );
}

export default function Page() {
  return (
    <Suspense>
      <AvatarPicker />
    </Suspense>
  );
}
