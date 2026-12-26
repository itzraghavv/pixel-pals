"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useRef } from "react";
import { LayoutEditor } from "@/components/layout-editor";
import { ButtonLink, ErrorNote, Loading, Panel } from "@/components/ui";
import { api, type Space } from "@/lib/api/client";
import { layoutOf, toRequest, type Layout } from "@/lib/editor/layout";
import { parseDimensions } from "@/lib/world/grid";

export default function EditPage() {
  const { id } = useParams<{ id: string }>();
  const space = useQuery({
    queryKey: ["space", id],
    queryFn: () => api.space(id),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (space.data?.role === "member") {
    return (
      <main className="mx-auto max-w-lg p-8">
        <Panel className="grid justify-items-start gap-4">
          <h1 className="text-3xl">Only the owner can edit this space</h1>
          <ButtonLink href={`/space/${id}`}>Go to the space</ButtonLink>
        </Panel>
      </main>
    );
  }
  if (space.data && space.isFetchedAfterMount)
    return <Editor space={space.data} />;
  if (space.error) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <ErrorNote error={space.error} onRetry={() => void space.refetch()} />
      </main>
    );
  }
  return <Loading>Loading the space</Loading>;
}

function Editor({ space }: { space: Space }) {
  const queries = useQueryClient();
  const size = useMemo(
    () => parseDimensions(space.dimensions),
    [space.dimensions],
  );
  const initial = useMemo(() => layoutOf(space), [space]);
  // Not taken from later refetches: the editor keeps showing what it opened with.
  const version = useRef(space.layoutVersion);
  const save = useMutation({
    mutationFn: (layout: Layout) =>
      api.saveLayout(space.id, {
        ...toRequest(layout),
        version: version.current,
      }),
    onSuccess: (saved) => {
      version.current = saved.version;
      return queries.invalidateQueries({ queryKey: ["space", space.id] });
    },
  });
  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)]">
      <header className="flex flex-wrap items-center gap-x-5 border-b-3 border-ink bg-white px-4 py-1.5">
        <h1 className="mr-auto text-2xl wrap-anywhere">Edit {space.name}</h1>
        <p role="status">
          {save.isPending ? "Saving…" : save.isSuccess ? "Layout saved." : ""}
        </p>
        <Link
          href={`/space/${space.id}`}
          className="underline underline-offset-4"
        >
          Enter space
        </Link>
        <Link href="/dashboard" className="underline underline-offset-4">
          Your spaces
        </Link>
      </header>
      <LayoutEditor
        size={size}
        initial={initial}
        withAreas
        saveLabel="Save layout"
        saving={save.isPending}
        onSave={save.mutateAsync}
      >
        <ErrorNote error={save.error} />
      </LayoutEditor>
    </div>
  );
}
