"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ReplayPlayer } from "@/components/replay-player";
import { Button, Dialog, ErrorNote, Loading } from "@/components/ui";
import { api } from "@/lib/api/client";

export default function ReplayPage() {
  const { id } = useParams<{ id: string }>();
  const space = useQuery({
    queryKey: ["space", id],
    queryFn: () => api.space(id),
  });
  const replay = useQuery({
    queryKey: ["replay", id],
    queryFn: () => api.replay(id),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const error = space.error ?? replay.error;
  return (
    <main className="mx-auto grid max-w-4xl gap-5 p-5">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="mr-auto text-4xl wrap-anywhere">
          Replay{space.data && `: ${space.data.name}`}
        </h1>
        {space.data?.role === "owner" && !!replay.data?.events.length && (
          <DeleteRecording id={id} recording={replay.data.enabled} />
        )}
        <Link href={`/space/${id}`} className="underline underline-offset-4">
          Back to the space
        </Link>
      </div>
      <ErrorNote
        error={error}
        onRetry={() => void Promise.all([space.refetch(), replay.refetch()])}
      />
      {!error && (space.isPending || replay.isPending) && (
        <Loading>Loading the recording</Loading>
      )}
      {space.data && replay.data && (
        <>
          {!replay.data.enabled && (
            <p>
              Replay is switched off for this space, so nothing new is recorded.
              The owner can switch it on from inside.
              {replay.data.events.length > 0 &&
                " What was recorded before stays here until it is 24 hours old, unless the owner deletes it."}
            </p>
          )}
          {replay.data.events.length === 0 ? (
            <p>Nothing is recorded from the last 24 hours.</p>
          ) : (
            <ReplayPlayer space={space.data} events={replay.data.events} />
          )}
          <p className="text-sm text-slate">
            Up to the last 24 hours, and less in a busy space, where the oldest
            moments make room for new ones. Quiet stretches are skipped. People
            inside private areas are not shown, but what they write to the whole
            space is, with their name.
          </p>
        </>
      )}
    </main>
  );
}

function DeleteRecording({
  id,
  recording,
}: {
  id: string;
  recording: boolean;
}) {
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.deleteReplay(id),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ["replay", id] });
      setOpen(false);
    },
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>Delete recording</Button>
      <Dialog
        title="Delete this recording?"
        open={open}
        onClose={() => setOpen(false)}
        busy={remove.isPending}
      >
        <p>
          Everything recorded in this space is erased for everyone. This cannot
          be undone.
          {recording &&
            " Replay is still on, so recording carries on from now."}
        </p>
        <ErrorNote error={remove.error} />
        <div className="flex gap-3">
          <Button
            tone="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete recording
          </Button>
          <Button disabled={remove.isPending} onClick={() => setOpen(false)}>
            Keep it
          </Button>
        </div>
      </Dialog>
    </>
  );
}
