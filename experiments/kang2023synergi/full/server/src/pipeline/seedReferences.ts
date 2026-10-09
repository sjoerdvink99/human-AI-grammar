/** tool_6 extract: selected_clips -> seed_references (papers cited in the chosen passages). */
import type { BibEntry, Clip, Paper, Work } from '../types.js';
import { findMarkers, resolveMarkers } from './parsePdf.js';
import { getWorks, overlap, resolveBibliographic } from '../scholar.js';

/** Resolve one bibliography entry of `paper` to a scholarly record (memoized on the entry). */
export async function resolveEntry(paper: Paper, entry: BibEntry): Promise<Work | null> {
  if (entry.work !== undefined) return entry.work;
  let work: Work | null = null;
  const refIds = paper.work?.referencedWorks || [];
  if (refIds.length) {
    const refs = await getWorks(refIds.slice(0, 300)).catch(() => []);
    let best: { w: Work; s: number } | null = null;
    for (const w of refs) {
      const s = overlap(w.title, entry.raw);
      if (s >= 0.8 && (!best || s > best.s)) best = { w, s };
    }
    work = best?.w ?? null;
  }
  if (!work) work = await resolveBibliographic(entry.raw).catch(() => null);
  entry.work = work;
  return work;
}

export async function extractSeedReferences(
  clips: Clip[],
  papers: Record<string, Paper>,
): Promise<{ seeds: Work[]; unresolved: string[] }> {
  const seeds = new Map<string, Work>();
  const unresolved: string[] = [];
  for (const clip of clips) {
    const paper = papers[clip.paperId];
    if (!paper) continue;
    const entries = resolveMarkers(findMarkers(clip.text), paper.bibliography);
    for (const e of entries) {
      const w = await resolveEntry(paper, e);
      if (w) seeds.set(w.id, w);
      else unresolved.push(e.raw.slice(0, 120));
    }
  }
  return { seeds: [...seeds.values()], unresolved };
}
