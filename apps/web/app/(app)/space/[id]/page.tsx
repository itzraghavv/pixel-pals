"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { ButtonLink, ErrorNote, Loading } from "@/components/ui";
import { World } from "@/components/world";
import { api } from "@/lib/api/client";

export default function SpacePage() {
  const { id } = useParams<{ id: string }>();
  // Always start from the current layout; the realtime service has already moved on.
  const space = useQuery({
    queryKey: ["space", id],
    queryFn: () => api.space(id),
    refetchOnMount: "always",
  });
  if (space.data && (space.isFetchedAfterMount || space.error)) {
    return (
      <World key={id} space={space.data} reload={() => void space.refetch()} />
    );
  }
  if (space.error) {
    return (
      <main className="mx-auto grid max-w-lg justify-items-start gap-4 p-8">
        <ErrorNote error={space.error} onRetry={() => void space.refetch()} />
        <ButtonLink href="/dashboard">Go to your spaces</ButtonLink>
      </main>
    );
  }
  return <Loading>Loading the space</Loading>;
}
