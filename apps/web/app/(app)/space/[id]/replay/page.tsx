"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ReplayPlayer } from "@/components/replay-player";
import { ErrorNote, Loading } from "@/components/ui";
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
      {space.data && replay.data && !replay.data.enabled && (
        <p>
          Replay is switched off for this space. The owner can switch it on from
          inside.
        </p>
      )}
      {space.data && replay.data?.enabled && (
        <>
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
