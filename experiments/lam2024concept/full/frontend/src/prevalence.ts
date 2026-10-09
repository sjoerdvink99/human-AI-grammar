import type { Normalization, Prevalence } from "./types";

/** Process 5, [tool_3 modify]: prevalence_1 + normalization_1 -> normalized_prevalence_1 (values in [0,1]). */
export function normalize(p: Prevalence, conceptIds: string[], sliceIds: string[], mode: Normalization): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  const maxCount = Math.max(1, ...conceptIds.flatMap((c) => sliceIds.map((s) => p.counts[c]?.[s] ?? 0)));
  for (const c of conceptIds) {
    out[c] = {};
    for (const s of sliceIds) {
      const n = p.counts[c]?.[s] ?? 0;
      let v: number;
      if (mode === "concept") v = n / Math.max(1, p.concept_totals[c] ?? 0);
      else if (mode === "slice") v = n / Math.max(1, p.slice_sizes[s] ?? 0);
      else v = n / maxCount;
      out[c][s] = v;
    }
  }
  return out;
}

export function label(p: Prevalence, c: string, s: string, mode: Normalization, v: number): string {
  const n = p.counts[c]?.[s] ?? 0;
  if (mode === "none") return String(n);
  return `${Math.round(v * 100)}%`;
}
