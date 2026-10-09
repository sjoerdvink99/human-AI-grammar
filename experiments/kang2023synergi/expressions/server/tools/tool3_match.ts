// tool_3 match: ranked_papers -> source_documents (full texts available as arXiv HTML).
import type { Paper, RankedPaper } from "../../shared/types.ts";
import { fetchArxivPaper } from "../arxiv.ts";

export const MAX_SOURCE_DOCS = 8;

export async function matchSourceDocuments(ranked: RankedPaper[], onDoc?: (title: string) => void): Promise<Paper[]> {
  const candidates = ranked.filter((r) => r.work.arxivId);
  const docs: Paper[] = [];
  for (let i = 0; i < candidates.length && docs.length < MAX_SOURCE_DOCS; i += 4) {
    const batch = candidates.slice(i, i + 4);
    const got = await Promise.all(batch.map((r) => fetchArxivPaper(r.work.arxivId!).catch(() => null)));
    got.forEach((p, j) => {
      if (p && docs.length < MAX_SOURCE_DOCS) {
        p.openalexId = batch[j].work.id;
        p.year = batch[j].work.year;
        if (p.title === p.arxivId) p.title = batch[j].work.title;
        docs.push(p);
        onDoc?.(p.title);
      }
    });
  }
  return docs;
}
