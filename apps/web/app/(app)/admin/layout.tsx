"use client";

import { useMe } from "@/components/auth-gate";
import { ButtonLink, Panel } from "@/components/ui";

/** Convenience only: the API checks the role on every catalogue request. */
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { data: me } = useMe();
  if (me?.role === "admin") return children;
  return (
    <main className="mx-auto max-w-lg p-8">
      <Panel className="grid justify-items-start gap-4">
        <h1 className="text-3xl">
          Only administrators can change the catalogue
        </h1>
        <ButtonLink href="/dashboard">Go to your spaces</ButtonLink>
      </Panel>
    </main>
  );
}
