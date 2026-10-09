import type { EntityRecord, ExtractedParagraph, Paragraph, RelationRecord } from "./types";

// [surface ($N1)]  or  [phrase ($R1, $N1, $N2)]
const ANNOTATION = /\[([^\[\]]*?)\s*\(\s*\$([NR]\d+)\s*(?:,\s*\$(N\d+)\s*,\s*\$(N\d+)\s*)?\)\s*\]/g;

/** Tool extract for one paragraph: r4 item -> r5 item + r6 slice + r7 slice. */
export function extractParagraph(annotated: string, paragraph: number): ExtractedParagraph {
  let plain = "";
  let last = 0;
  const entities: EntityRecord[] = [];
  const relations: RelationRecord[] = [];
  for (const m of annotated.matchAll(ANNOTATION)) {
    const [whole, surfaceRaw, id, src, tgt] = m;
    plain += annotated.slice(last, m.index);
    const surface = surfaceRaw.trim();
    const start = plain.length;
    plain += surface;
    const end = plain.length;
    last = m.index! + whole.length;
    if (id.startsWith("N") && !src) {
      entities.push({ id, label: surface, paragraph, start, end });
    } else if (id.startsWith("R") && src && tgt) {
      relations.push({ id, label: surface, source: src, target: tgt, paragraph, start, end });
    }
    // Malformed combos (N with endpoints, R without) are dropped; tool evaluate reports leftovers.
  }
  plain += annotated.slice(last);
  return { plain, entities, relations };
}

/** Tool extract over the whole collection r4* -> r5* + r6* + r7*. */
export function extractAll(paragraphs: Paragraph[]): ExtractedParagraph[] {
  return paragraphs.map((p, i) => extractParagraph(p.annotated, i));
}

/** Canonical label per entity id: the longest non-pronoun mention, else the first. */
export function entityLabels(extracted: ExtractedParagraph[]): Map<string, string> {
  const PRONOUNS = new Set(["it", "its", "they", "them", "this", "that", "these", "those", "he", "she", "his", "her", "their", "which"]);
  const labels = new Map<string, string>();
  for (const p of extracted) {
    for (const e of p.entities) {
      const cur = labels.get(e.id);
      const isPronoun = PRONOUNS.has(e.label.toLowerCase());
      if (cur === undefined) labels.set(e.id, e.label);
      else if (!isPronoun && PRONOUNS.has(cur.toLowerCase())) labels.set(e.id, e.label);
    }
  }
  return labels;
}

/** Highest numeric entity id used, for continuing numbering in follow-up prompts. */
export function maxEntityNumber(extracted: ExtractedParagraph[]): number {
  let max = 0;
  for (const p of extracted) for (const e of p.entities) max = Math.max(max, Number(e.id.slice(1)));
  for (const p of extracted) for (const r of p.relations) {
    max = Math.max(max, Number(r.source.slice(1)), Number(r.target.slice(1)));
  }
  return max;
}
