import type { ExtractedParagraph, Highlight } from "./types";

/** Process 8 — tool match: selected node r31 -> text spans r32 + node r33; tool modify applies them as a highlight (r34, r35). */
export function matchNode(p: ExtractedParagraph, paragraph: number, nodeId: string): Highlight {
  const spans = p.entities.filter((e) => e.id === nodeId).map((e) => [e.start, e.end] as [number, number]);
  return { paragraph, nodeIds: [nodeId], edgeIds: [], spans };
}

/** Process 9 — tool match: selected text span r36 -> overlapping entities/relations r37 + their spans r38. */
export function matchSpan(p: ExtractedParagraph, paragraph: number, start: number, end: number): Highlight | null {
  const overlaps = (s: number, e: number) => s < end && e > start;
  const ents = p.entities.filter((e) => overlaps(e.start, e.end));
  const rels = p.relations.filter((r) => overlaps(r.start, r.end));
  if (ents.length === 0 && rels.length === 0) return null;
  const nodeIds = new Set(ents.map((e) => e.id));
  for (const r of rels) { nodeIds.add(r.source); nodeIds.add(r.target); }
  const spans: [number, number][] = [...ents, ...rels].map((x) => [x.start, x.end]);
  return { paragraph, nodeIds: [...nodeIds], edgeIds: rels.map((r) => r.id), spans };
}

/** Process 13 — tool extract: selected relation r49 -> its endpoints r50 + phrase and endpoint spans r51. */
export function extractRelation(p: ExtractedParagraph, paragraph: number, relationId: string): Highlight {
  const rel = p.relations.find((r) => r.id === relationId);
  if (!rel) return { paragraph, nodeIds: [], edgeIds: [], spans: [] };
  const nodeIds = [rel.source, rel.target];
  const spans: [number, number][] = [[rel.start, rel.end]];
  for (const e of p.entities) if (nodeIds.includes(e.id)) spans.push([e.start, e.end]);
  return { paragraph, nodeIds, edgeIds: [rel.id], spans };
}
