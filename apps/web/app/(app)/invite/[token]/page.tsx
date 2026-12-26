"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { Button, ButtonLink, Panel, errorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api/client";

export default function Invite() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const queries = useQueryClient();
  const accept = useMutation({
    mutationFn: () => api.acceptInvite(token),
    onSuccess: ({ spaceId }) => {
      void queries.invalidateQueries({ queryKey: ["spaces"] });
      router.replace(`/space/${spaceId}`);
    },
  });
  const expired =
    accept.error instanceof ApiError && accept.error.status === 404;
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center p-5">
      <Panel className="grid gap-4">
        <h1 className="text-4xl">You have been invited to a space</h1>
        <p>
          People in the space can see your username and avatar once you join.
        </p>
        {accept.error && (
          <p role="alert" className="font-semibold text-danger">
            {expired
              ? "This invite has expired or is not valid. Ask for a new link."
              : errorText(accept.error)}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            tone="primary"
            disabled={accept.isPending || expired}
            onClick={() => accept.mutate()}
          >
            Join space
          </Button>
          <ButtonLink href="/dashboard">Go to your spaces</ButtonLink>
        </div>
      </Panel>
    </main>
  );
}
