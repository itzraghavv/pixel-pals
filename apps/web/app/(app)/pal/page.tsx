"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Header } from "@/components/header";
import { Button, ErrorNote, Field, Loading, Panel } from "@/components/ui";
import { api, type Pal } from "@/lib/api/client";

const SPECIES = [
  ["ember", "Ember", "A fire fox"],
  ["pebble", "Pebble", "A rock turtle"],
  ["sprout", "Sprout", "A seedling"],
] as const;

export default function PalPage() {
  const pal = useQuery({
    queryKey: ["pal"],
    queryFn: api.pal,
    refetchOnMount: "always",
  });
  return (
    <>
      <Header />
      <main className="mx-auto grid max-w-2xl gap-6 p-5">
        <ErrorNote error={pal.error} onRetry={() => void pal.refetch()} />
        {pal.isPending && <Loading>Looking for your pal</Loading>}
        {pal.data && <Progress pal={pal.data} />}
        {pal.data !== undefined && <PalForm pal={pal.data} />}
      </main>
    </>
  );
}

function Progress({ pal }: { pal: Pal }) {
  return (
    <Panel className="flex items-center gap-5">
      <PalImage species={pal.species} size={96} />
      <div className="grid min-w-0 flex-1 gap-2">
        <h2 className="text-3xl wrap-anywhere">{pal.name}</h2>
        <p>
          Level {pal.level}, {pal.mood}
        </p>
        <progress
          className="h-3 w-full"
          aria-label="Progress to the next level"
          value={pal.xp - pal.levelXp}
          max={pal.nextLevelXp - pal.levelXp}
        />
        <p className="text-sm text-slate">
          {pal.nextLevelXp - pal.xp} XP to level {pal.level + 1}
        </p>
      </div>
    </Panel>
  );
}

function PalForm({ pal }: { pal: Pal | null }) {
  const queries = useQueryClient();
  const [species, setSpecies] = useState(pal?.species ?? "ember");
  const [name, setName] = useState(pal?.name ?? "");
  const save = useMutation({
    mutationFn: () => api.setPal({ species, name }),
    onSuccess: (saved) => queries.setQueryData(["pal"], saved),
  });
  return (
    <Panel>
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div>
          <h1 className="text-4xl">
            {pal ? "Change your pal" : "Adopt a pal"}
          </h1>
          <p className="mt-2">
            It follows you around and grows while you spend time, focus and chat
            in spaces.
          </p>
        </div>
        <fieldset className="grid grid-cols-3 gap-3">
          <legend className="sr-only">Species</legend>
          {SPECIES.map(([id, label, hint]) => (
            <label
              key={id}
              className="grid cursor-pointer justify-items-center gap-1 border-3 border-transparent bg-floor p-3 text-center has-checked:border-ink has-checked:bg-butter has-focus-visible:outline-3 has-focus-visible:outline-offset-4"
            >
              <input
                type="radio"
                name="species"
                className="sr-only"
                checked={species === id}
                onChange={() => setSpecies(id)}
              />
              <PalImage species={id} size={64} />
              <span className="font-semibold">{label}</span>
              <span className="text-sm text-slate">{hint}</span>
            </label>
          ))}
        </fieldset>
        <Field
          label="Pal's name"
          required
          maxLength={20}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <ErrorNote error={save.error} />
        {save.isSuccess && (
          <p role="status">
            Saved. If you have a space open in another tab, leave and rejoin it
            to see your pal there.
          </p>
        )}
        <Button type="submit" tone="primary" disabled={save.isPending}>
          {pal ? "Save changes" : "Adopt"}
        </Button>
      </form>
    </Panel>
  );
}

function PalImage({ species, size }: { species: string; size: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled
    <img
      src={`/assets/pals/${species}.png`}
      alt=""
      width={size}
      height={size}
      className="[image-rendering:pixelated]"
    />
  );
}
