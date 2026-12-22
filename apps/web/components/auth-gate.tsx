"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api/client";
import { refresh, useSession } from "@/lib/session";
import { Loading, ErrorNote } from "./ui";

export function useMe() {
  const signedIn = useSession((session) => session.status === "in");
  return useQuery({ queryKey: ["me"], queryFn: api.me, enabled: signedIn });
}

/** Restores the session from the refresh cookie and keeps signed-out visitors away. */
export function AuthGate({ children }: { children: ReactNode }) {
  const status = useSession((session) => session.status);
  const [failure, setFailure] = useState<unknown>(null);
  const router = useRouter();
  const pathname = usePathname();
  const me = useMe();

  const restore = () => {
    setFailure(null);
    refresh().catch(setFailure);
  };
  useEffect(() => {
    if (useSession.getState().status === "loading") refresh().catch(setFailure);
  }, []);

  const here = encodeURIComponent(pathname);
  const needsAvatar =
    me.data && !me.data.avatar && pathname !== "/onboarding/avatar";
  useEffect(() => {
    if (status === "out") router.replace(`/signin?next=${here}`);
    else if (needsAvatar) router.replace(`/onboarding/avatar?next=${here}`);
  }, [status, needsAvatar, here, router]);

  const error = failure ?? me.error;
  if (error) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <ErrorNote
          error={error}
          onRetry={failure ? restore : () => void me.refetch()}
        />
      </main>
    );
  }
  if (status !== "in" || !me.data || needsAvatar) return <Loading />;
  return children;
}
