import type { Metadata } from "next";
import { Suspense } from "react";
import { SystemsBrowser } from "@/components/systems/systems-browser";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { loadRecords } from "@/lib/repository";

export const metadata: Metadata = { title: "Systems" };

export default function SystemsPage() {
  const records = loadRecords();
  return (
    <>
      <PageHeader
        title="Systems"
        description="Every system in the corpus with structure derived from its grammar processes."
      />
      {records.length > 0 ? (
        <Suspense>
          <SystemsBrowser records={records} />
        </Suspense>
      ) : (
        <EmptyState title="The repository is empty">
          Add a system or run <code className="font-mono">npm run db:seed</code> to load example systems.
        </EmptyState>
      )}
    </>
  );
}
