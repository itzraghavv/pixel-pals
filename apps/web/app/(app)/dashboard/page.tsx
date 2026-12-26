"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Header } from "@/components/header";
import { SpacePreview } from "@/components/space-preview";
import {
  Button,
  ButtonLink,
  Dialog,
  ErrorNote,
  Field,
  Loading,
  Panel,
} from "@/components/ui";
import { api, type SpaceSummary } from "@/lib/api/client";

export default function Dashboard() {
  const [creating, setCreating] = useState(false);
  const mine = useQuery({ queryKey: ["spaces"], queryFn: api.spaces });
  const shared = useQuery({
    queryKey: ["spaces", "shared"],
    queryFn: api.sharedSpaces,
  });
  return (
    <>
      <Header />
      <main className="mx-auto grid max-w-6xl gap-10 px-5 py-10">
        <section aria-labelledby="mine" className="grid gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 id="mine" className="text-4xl">
              Your spaces
            </h1>
            <Button tone="primary" onClick={() => setCreating(true)}>
              New space
            </Button>
          </div>
          {mine.isPending && <Loading>Loading spaces</Loading>}
          <ErrorNote error={mine.error} onRetry={() => void mine.refetch()} />
          {mine.data?.length === 0 && (
            <Panel className="grid justify-items-start gap-3">
              <h2 className="text-2xl">You have no spaces yet</h2>
              <p>Create one from a map, then invite people with a link.</p>
            </Panel>
          )}
          <SpaceGrid spaces={mine.data} owned />
        </section>
        <section aria-labelledby="shared" className="grid gap-5">
          <h2 id="shared" className="text-3xl">
            Shared with you
          </h2>
          {shared.isPending && <Loading>Loading spaces</Loading>}
          <ErrorNote
            error={shared.error}
            onRetry={() => void shared.refetch()}
          />
          {shared.data?.length === 0 && (
            <p>Spaces you join from an invite link appear here.</p>
          )}
          <SpaceGrid spaces={shared.data} />
        </section>
      </main>
      <Dialog
        title="New space"
        open={creating}
        onClose={() => setCreating(false)}
      >
        <NewSpace onCancel={() => setCreating(false)} />
      </Dialog>
    </>
  );
}

function SpaceGrid({
  spaces,
  owned = false,
}: {
  spaces?: SpaceSummary[];
  owned?: boolean;
}) {
  if (!spaces?.length) return null;
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-6">
      {spaces.map((space) => (
        <li key={space.id}>
          <SpaceCard space={space} owned={owned} />
        </li>
      ))}
    </ul>
  );
}

function SpaceCard({ space, owned }: { space: SpaceSummary; owned: boolean }) {
  const queries = useQueryClient();
  const Heading = owned ? "h2" : "h3";
  const [open, setOpen] = useState<"invite" | "delete" | null>(null);
  const remove = useMutation({
    mutationFn: () => api.deleteSpace(space.id),
    onSuccess: () => {
      setOpen(null);
      return queries.invalidateQueries({ queryKey: ["spaces"] });
    },
  });
  return (
    <article className="pixel-edge bg-white">
      <SpacePreview id={space.id} />
      <div className="grid gap-3 border-t-3 border-ink p-4">
        <div>
          <Heading className="text-2xl wrap-anywhere">{space.name}</Heading>
          <p className="text-slate">
            {space.dimensions.replace("x", " × ")} tiles
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink
            tone="primary"
            href={`/space/${space.id}`}
            aria-label={`Enter ${space.name}`}
          >
            Enter
          </ButtonLink>
          {owned && (
            <>
              <ButtonLink
                href={`/space/${space.id}/edit`}
                aria-label={`Edit ${space.name}`}
              >
                Edit
              </ButtonLink>
              <Button
                onClick={() => setOpen("invite")}
                aria-label={`Invite people to ${space.name}`}
              >
                Invite
              </Button>
              <Button
                onClick={() => setOpen("delete")}
                aria-label={`Delete ${space.name}`}
              >
                Delete
              </Button>
            </>
          )}
        </div>
      </div>
      <Dialog
        title={`Invite people to ${space.name}`}
        open={open === "invite"}
        onClose={() => setOpen(null)}
      >
        <InviteLink id={space.id} />
      </Dialog>
      <Dialog
        title={`Delete ${space.name}?`}
        open={open === "delete"}
        onClose={() => setOpen(null)}
      >
        <p>
          Its layout and chat history are deleted, and everyone inside is
          disconnected. This cannot be undone.
        </p>
        <ErrorNote error={remove.error} />
        <div className="flex gap-3">
          <Button
            tone="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete space
          </Button>
          <Button onClick={() => setOpen(null)}>Keep space</Button>
        </div>
      </Dialog>
    </article>
  );
}

function InviteLink({ id }: { id: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const invite = useQuery({
    queryKey: ["invite", id],
    queryFn: () => api.invite(id),
    staleTime: Infinity,
  });
  if (invite.isPending) return <Loading>Creating a link</Loading>;
  if (invite.error)
    return (
      <ErrorNote error={invite.error} onRetry={() => void invite.refetch()} />
    );
  const url = `${window.location.origin}/invite/${invite.data.token}`;
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <>
      <Field
        label="Invite link"
        hint="Anyone with this link can join for the next 7 days."
        readOnly
        value={url}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="flex items-center gap-3">
        <Button tone="primary" onClick={copy}>
          Copy link
        </Button>
        <p role="status">
          {copied === true
            ? "Link copied."
            : copied === false
              ? "Select the link and copy it."
              : ""}
        </p>
      </div>
    </>
  );
}

function NewSpace({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const queries = useQueryClient();
  const maps = useQuery({ queryKey: ["maps"], queryFn: api.maps });
  const [choice, setChoice] = useState<string | null>(null);
  const mapId = choice ?? maps.data?.[0]?.id ?? "";
  const create = useMutation({
    mutationFn: api.createSpace,
    onSuccess: ({ spaceId }) => {
      void queries.invalidateQueries({ queryKey: ["spaces"] });
      router.push(`/space/${spaceId}`);
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    if (!name) return;
    create.mutate(
      mapId
        ? { name, mapId }
        : {
            name,
            dimensions: `${Number(form.get("width"))}x${Number(form.get("height"))}`,
          },
    );
  };
  const option =
    "grid cursor-pointer gap-2 border-3 border-transparent bg-floor p-2 hover:border-slate has-checked:border-ink has-checked:bg-butter has-focus-visible:outline-3 has-focus-visible:outline-offset-4";
  return (
    <form onSubmit={submit} className="grid gap-5">
      <Field
        label="Name"
        name="name"
        required
        maxLength={100}
        autoComplete="off"
      />
      {maps.isPending && <Loading>Loading maps</Loading>}
      <ErrorNote error={maps.error} onRetry={() => void maps.refetch()} />
      <fieldset className="grid max-h-80 grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-3">
        <legend className="mb-1.5 font-semibold">Start from</legend>
        {maps.data?.map((map) => (
          <label key={map.id} className={option}>
            <input
              type="radio"
              name="map"
              className="sr-only"
              checked={mapId === map.id}
              onChange={() => setChoice(map.id)}
            />
            {map.thumbnail ? (
              <Image
                unoptimized
                src={map.thumbnail}
                alt=""
                width={320}
                height={214}
                className="aspect-3/2 w-full object-cover"
              />
            ) : (
              <span className="block aspect-3/2 bg-white" />
            )}
            <span>
              <span className="block font-display text-lg wrap-anywhere">
                {map.name}
              </span>
              <span className="text-sm">
                {map.dimensions.replace("x", " × ")} tiles
              </span>
            </span>
          </label>
        ))}
        <label className={option}>
          <input
            type="radio"
            name="map"
            className="sr-only"
            checked={!mapId}
            onChange={() => setChoice("")}
          />
          <span className="block aspect-3/2 bg-[conic-gradient(#e9d3ae_25%,#e2c99f_0_50%,#e9d3ae_0_75%,#e2c99f_0)] bg-size-[32px_32px]" />
          <span>
            <span className="block font-display text-lg">Blank</span>
            <span className="text-sm">Choose the size</span>
          </span>
        </label>
      </fieldset>
      {!mapId && (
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
            defaultValue={15}
            required
          />
        </div>
      )}
      <ErrorNote error={create.error} />
      <div className="flex gap-3">
        <Button type="submit" tone="primary" disabled={create.isPending}>
          Create space
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
