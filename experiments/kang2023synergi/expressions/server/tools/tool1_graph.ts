// tool_1 execute: seed_references -> citation_graph (seeds, their references, and their most-cited citing works).
import type { CitationGraph, WorkRecord } from "../../shared/types.ts";
import { citingWorks, shortId, toRecord, worksByIds, type RawWork } from "../openalex.ts";

export const MAX_REFS_PER_SEED = 40;
export const MAX_CITING_PER_SEED = 25;

export async function buildCitationGraph(seedRaw: RawWork[]): Promise<CitationGraph> {
  const raw = new Map<string, RawWork>();
  for (const s of seedRaw) raw.set(shortId(s.id), s);

  const refIds = seedRaw.flatMap((s) => (s.referenced_works ?? []).slice(0, MAX_REFS_PER_SEED).map(shortId));
  for (const w of await worksByIds(refIds.filter((id) => !raw.has(id)))) raw.set(shortId(w.id), w);
  for (const s of seedRaw) for (const w of await citingWorks(s.id, MAX_CITING_PER_SEED)) if (!raw.has(shortId(w.id))) raw.set(shortId(w.id), w);

  const edges: { from: string; to: string }[] = [];
  const seen = new Set<string>();
  for (const [id, w] of raw) {
    for (const r of w.referenced_works ?? []) {
      const to = shortId(r);
      if (raw.has(to) && to !== id && !seen.has(`${id}>${to}`)) {
        seen.add(`${id}>${to}`);
        edges.push({ from: id, to });
      }
    }
  }
  const nodes: WorkRecord[] = [...raw.values()].map(toRecord);
  return { nodes, edges, seeds: seedRaw.map((s) => shortId(s.id)) };
}
