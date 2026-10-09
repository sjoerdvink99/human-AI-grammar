import type { ExtractedParagraph, ParagraphEvaluation } from "./types";

/** Tool evaluate (process 2): r4* + r6* + r7* -> r9*. Errors trigger model repair; warnings are only shown. */
export function evaluateParagraphs(extracted: ExtractedParagraph[]): ParagraphEvaluation[] {
  const defined = new Set<string>();
  for (const p of extracted) for (const e of p.entities) defined.add(e.id);

  // First non-pronoun label of each id, to detect one id used for different entities.
  const PRON = /^(it|its|they|them|this|that|these|those|he|she|his|her|their|which)$/i;
  const firstLabel = new Map<string, { label: string; paragraph: number }>();
  for (const p of extracted) for (const e of p.entities) {
    if (!PRON.test(e.label) && !firstLabel.has(e.id)) firstLabel.set(e.id, { label: e.label, paragraph: e.paragraph });
  }
  const norm = (s: string) => s.toLowerCase().replace(/^(the|a|an|this|these|those)\s+/, "").replace(/s$/, "");

  return extracted.map((p, i) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const reported = new Set<string>();
    for (const e of p.entities) {
      const f = firstLabel.get(e.id);
      if (!f || f.paragraph >= i || PRON.test(e.label) || reported.has(e.id)) continue;
      const a = norm(f.label), b = norm(e.label);
      if (!a.includes(b) && !b.includes(a)) {
        reported.add(e.id);
        warnings.push(`$${e.id} is "${e.label}" here but "${f.label}" in ¶${f.paragraph + 1}; merging by id may join different entities (merge by label instead).`);
      }
    }
    if (/\(\s*\$[NR]\d*|\$[NR]\d+/.test(p.plain)) errors.push("Malformed annotation: an id like $N1 or $R1 is left in the text.");
    if (/\[[^\]]*\]/.test(p.plain)) errors.push("Malformed annotation: square-bracketed text that is not a valid annotation.");
    for (const r of p.relations) {
      for (const end of [r.source, r.target]) {
        if (!defined.has(end)) errors.push(`Relation $${r.id} ("${r.label}") refers to $${end}, which is never marked as an entity.`);
      }
      if (r.source === r.target) warnings.push(`Relation $${r.id} connects $${r.source} to itself.`);
    }
    if (p.entities.length === 0) errors.push("No entities are marked in this paragraph.");
    else if (p.relations.length === 0) warnings.push("No relations are marked; the diagram has no links.");
    return { paragraph: i, valid: errors.length === 0, errors, warnings };
  });
}
