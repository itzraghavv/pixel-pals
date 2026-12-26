"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api/client";
import { Button, Dialog, ErrorNote, Field, Loading } from "./ui";

/** Only the owner of a space can create invites. */
export function InviteDialog({
  space,
  open,
  onClose,
}: {
  space: { id: string; name: string };
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      title={`Invite people to ${space.name}`}
      open={open}
      onClose={onClose}
    >
      <InviteLink id={space.id} />
    </Dialog>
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
