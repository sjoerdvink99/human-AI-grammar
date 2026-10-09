// tool_6: the paper library. Server-side operations:
//  - extract (process 2): selected_clips -> seed_references
//  - execute (process 6): selected_reference -> paper_2 (and loading paper_1)
// The client-side tool_6 operations (select supporting contexts, extract outline references) live in client/src/tool6.ts.
import type { Clip, Paper, WorkRecord, CitedRef } from "../../shared/types.ts";
import { fetchArxivPaper } from "../arxiv.ts";
import { searchByTitle, toRecord, workFromArxiv, type RawWork } from "../openalex.ts";

export const MAX_SEEDS = 8;

export async function resolveWork(ref: { title: string; arxivId?: string }): Promise<RawWork | null> {
  if (ref.arxivId) {
    const w = await workFromArxiv(ref.arxivId);
    if (w) return w;
  }
  return searchByTitle(ref.title);
}

/** [tool_6 extract] selected_clips_1 -> seed_references_1 */
export async function extractSeedReferences(clips: Clip[]): Promise<{ seeds: WorkRecord[]; raw: RawWork[] }> {
  const wanted: { title: string; arxivId?: string }[] = [];
  for (const clip of clips) {
    if (clip.cites.length) wanted.push(...clip.cites.map((c) => ({ title: c.title, arxivId: c.arxivId })));
    else {
      // A clip without citations points at its own paper.
      const arxivId = clip.paperId.startsWith("arxiv:") ? clip.paperId.slice(6) : undefined;
      wanted.push({ title: clip.paperTitle, arxivId });
    }
  }
  const raw: RawWork[] = [];
  const seen = new Set<string>();
  for (const w of wanted) {
    if (raw.length >= MAX_SEEDS) break;
    const r = await resolveWork(w);
    if (r && !seen.has(r.id)) {
      seen.add(r.id);
      raw.push(r);
    }
  }
  return { seeds: raw.map(toRecord), raw };
}

export async function loadArxivPaper(arxivId: string): Promise<Paper | null> {
  const paper = await fetchArxivPaper(arxivId);
  if (!paper) return null;
  const w = await workFromArxiv(arxivId);
  if (w) {
    const rec = toRecord(w);
    paper.openalexId = rec.id;
    paper.year = rec.year;
    if (rec.authors) paper.authors = rec.authors;
  }
  return paper;
}

function abstractOnlyPaper(rec: WorkRecord, note: string): Paper {
  return {
    id: `openalex:${rec.id}`,
    openalexId: rec.id,
    title: rec.title,
    authors: rec.authors,
    year: rec.year,
    abstract: rec.abstract,
    sections: [
      { title: "Note", paragraphs: [{ id: "n0", segments: [{ kind: "text", text: note }] }] },
      ...(rec.abstract ? [{ title: "Abstract", paragraphs: [{ id: "a0", segments: [{ kind: "text" as const, text: rec.abstract }] }] }] : []),
    ],
    bibliography: {},
    fullText: false,
  };
}

/** [tool_6 execute] selected_reference_1 -> paper_2 */
export async function openReference(ref: Pick<CitedRef, "title" | "arxivId" | "authors" | "year">): Promise<Paper> {
  if (ref.arxivId) {
    const p = await loadArxivPaper(ref.arxivId);
    if (p) return p;
  }
  const w = await resolveWork(ref);
  if (w) {
    const rec = toRecord(w);
    if (rec.arxivId) {
      const p = await loadArxivPaper(rec.arxivId);
      if (p) return p;
    }
    return abstractOnlyPaper(rec, "No open full text was found on arXiv for this paper; showing its abstract from OpenAlex. You can still clip from it.");
  }
  return abstractOnlyPaper(
    { id: "unknown", title: ref.title, authors: ref.authors, year: ref.year },
    "This reference could not be resolved to an indexed paper.",
  );
}
