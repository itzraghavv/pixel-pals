"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Header } from "@/components/header";
import { LayoutEditor } from "@/components/layout-editor";
import { Button, ErrorNote, Field, Panel } from "@/components/ui";
import { api } from "@/lib/api/client";
import { toRequest, type Layout, type Size } from "@/lib/editor/layout";

type Draft = { name: string; size: Size; image: File | null };

export default function MapBuilder() {
  const [draft, setDraft] = useState<Draft | null>(null);
  if (draft) return <Builder draft={draft} />;
  const start = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const image = form.get("image") as File;
    setDraft({
      name: String(form.get("name")).trim(),
      size: {
        width: Number(form.get("width")),
        height: Number(form.get("height")),
      },
      image: image.size ? image : null,
    });
  };
  return (
    <>
      <Header />
      <main className="mx-auto max-w-lg px-5 py-10">
        <Panel>
          <form onSubmit={start} className="grid gap-5">
            <h1 className="text-4xl">Build a map</h1>
            <Field
              label="Map name"
              name="name"
              required
              maxLength={100}
              pattern=".*\S.*"
              autoComplete="off"
            />
            <div className="grid grid-cols-2 gap-4">
              <Field
                label="Width in tiles"
                name="width"
                type="number"
                min={1}
                max={1000}
                defaultValue={20}
                required
              />
              <Field
                label="Height in tiles"
                name="height"
                type="number"
                min={1}
                max={1000}
                defaultValue={14}
                required
              />
            </div>
            <Field
              label="Thumbnail (optional)"
              name="image"
              type="file"
              accept="image/png,image/webp"
              hint="Shown when people choose a map. PNG or WebP, up to 2 MB."
            />
            <Button type="submit" tone="primary" className="justify-self-start">
              Start building
            </Button>
          </form>
        </Panel>
      </main>
    </>
  );
}

function Builder({ draft }: { draft: Draft }) {
  const router = useRouter();
  const queries = useQueryClient();
  const publish = useMutation({
    mutationFn: async (layout: Layout) =>
      api.createMap({
        name: draft.name,
        dimensions: `${draft.size.width}x${draft.size.height}`,
        thumbnail: draft.image ? await api.upload(draft.image) : undefined,
        defaultElements: toRequest(layout).elements,
      }),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ["maps"] });
      router.push("/admin");
    },
  });
  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)]">
      <header className="flex flex-wrap items-center gap-x-5 border-b-3 border-ink bg-white px-4 py-1.5">
        <h1 className="mr-auto text-2xl wrap-anywhere">Map: {draft.name}</h1>
        <Link href="/admin" className="underline underline-offset-4">
          Catalogue
        </Link>
      </header>
      <LayoutEditor
        size={draft.size}
        saveLabel="Add map"
        saving={publish.isPending}
        onSave={publish.mutateAsync}
      >
        <ErrorNote error={publish.error} />
      </LayoutEditor>
    </div>
  );
}
