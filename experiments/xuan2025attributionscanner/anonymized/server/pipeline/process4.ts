// Process 4 — annotate clusters.
// (r16 + r17 + r19 + r9 + r14) -> [human assign] -> r20 -> [tool_6 evaluate] -> r21
// -> [human modify] -> back to (r20 + r9 + r14)
import type { Analysis, Annotation, AnnotationScore, DatasetInfo } from '../types.ts';

export const VERDICTS: Annotation['verdict'][] = ['spurious', 'genuine-error', 'correct', 'unclear'];

/** Validates a human-entered annotation (r20) before it is stored. */
export function validateAnnotation(x: Partial<Annotation>, a: Analysis, info: DatasetInfo): string | null {
  if (typeof x.cluster !== 'number' || !a.clusters.includes(x.cluster)) return 'unknown cluster';
  if (!x.name || !x.name.trim()) return 'name is required';
  if (!x.verdict || !VERDICTS.includes(x.verdict)) return 'invalid verdict';
  if (!Array.isArray(x.concepts) || x.concepts.some((c) => !info.concepts.includes(c))) return 'unknown concept';
  if (x.verdict === 'spurious' && x.concepts.length === 0) return 'a spurious annotation must name the concept(s) the model relies on';
  return null;
}

/**
 * [tool_6 evaluate]: scores each annotation (r21) against the analysis.
 * - accuracyGap: cluster accuracy − overall accuracy (negative = cluster is worse)
 * - conceptReliance: share of the cluster's feature mass carried by the annotated concepts
 * - saliencyShare: share of the cluster's saliency mass in cells where the annotated concepts are present
 */
export function tool6EvaluateAnnotations(anns: Annotation[], a: Analysis, info: DatasetInfo): AnnotationScore[] {
  return anns.map((ann) => {
    const idx = a.clusters.map((c, i) => (c === ann.cluster ? i : -1)).filter((i) => i >= 0);
    const ks = ann.concepts.map((c) => info.concepts.indexOf(c)).filter((k) => k >= 0);
    const st = a.overview.clusterStats.find((s) => s.cluster === ann.cluster);
    let flagged = 0;
    let total = 0;
    let salIn = 0;
    let salAll = 0;
    for (const i of idx) {
      const f = a.features[i];
      total += f.concepts.reduce((s, v) => s + v, 0);
      flagged += ks.reduce((s, k) => s + f.concepts[k], 0);
      a.saliency[i].forEach((v, c) => {
        salAll += v;
        if (ks.some((k) => f.grids[k][c] >= 0.5 * (f.concepts[k] || 1))) salIn += v;
      });
    }
    return {
      annotationId: ann.id,
      accuracyGap: (st?.accuracy ?? 0) - a.overview.overallAccuracy,
      conceptReliance: total ? flagged / total : 0,
      saliencyShare: salAll && ks.length ? salIn / salAll : 0,
    };
  });
}
