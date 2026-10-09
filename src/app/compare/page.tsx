import type { Metadata } from "next";
import { Suspense } from "react";
import { CompareView } from "@/components/compare/compare-view";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { loadEmbeddingMap } from "@/lib/embeddings";
import { loadRecords } from "@/lib/repository";

export const metadata: Metadata = { title: "Compare" };

export default function ComparePage() {
  const records = loadRecords();
  return (
    <>
      <PageHeader
        title="Compare"
        description="Compare systems across the corpus: who acts in each process, which interaction archetypes recur, where similar tasks sit on a map of meaning, how representations flow between actors, and which combinations no system uses yet."
      />
      {records.length > 0 ? (
        <Suspense>
          <CompareView records={records} map={loadEmbeddingMap()} />
        </Suspense>
      ) : <EmptyState title="No systems to compare yet" />}
    </>
  );
}
