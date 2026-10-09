// tool_2: data sampling and composition.
//   process 1  [tool_2 extract] r4 -> r5 (seed batch)
//   process 1  [tool_2 compose] r3 + r2 + r5 + r7* -> r8
//   process 2  [tool_2 extract] r10 -> r11 (next instance)
//   process 2  [tool_2 compose] r8 + r11 + r16 + r17 + r18 -> r8_2
import type { Doc, FeatureRow, FeedbackRecord, InstanceRecord, PoolRecord, TrainingRow } from "../types.js";

function cosine(a: Record<string, number>, b: Record<string, number>): number {
  let s = 0;
  for (const [t, w] of Object.entries(a)) if (b[t]) s += w * b[t];
  return s; // rows are L2-normalised
}

/**
 * [tool_2 extract] -> r5: a diverse seed batch, chosen by farthest-point sampling on
 * TF-IDF cosine distance so the first labels cover different kinds of documents.
 */
export function extractSeedBatch(features: FeatureRow[], size = 8): string[] {
  if (features.length === 0) return [];
  const chosen: FeatureRow[] = [features[0]];
  while (chosen.length < Math.min(size, features.length)) {
    let best: FeatureRow | null = null;
    let bestDist = -1;
    for (const f of features) {
      if (chosen.includes(f)) continue;
      const d = Math.min(...chosen.map((c) => 1 - cosine(f.tfidf, c.tfidf)));
      if (d > bestDist) {
        bestDist = d;
        best = f;
      }
    }
    chosen.push(best!);
  }
  return chosen.map((c) => c.id);
}

/** [tool_2 compose] -> r8 (process 1): training set from the labeled seed batch. */
export function composeTrainingSet(
  docs: Doc[],
  selection: string[],
  batch: string[],
  labels: Record<string, string>,
): TrainingRow[] {
  const sel = new Set(selection);
  const byId = new Map(docs.map((d) => [d.id, d]));
  return batch
    .filter((id) => sel.has(id) && labels[id])
    .map((id) => ({ id, text: byId.get(id)!.text, label: labels[id], rationale: [], avoid: [], source: "seed" as const }));
}

/** [tool_2 extract] -> r11: uncertainty sampling — the pool item with the smallest classifier margin. */
export function extractNextInstance(pool: PoolRecord, docs: Doc[]): InstanceRecord | null {
  if (pool.items.length === 0) return null;
  const pick = [...pool.items].sort((a, b) => a.margin - b.margin || a.id.localeCompare(b.id))[0];
  const doc = docs.find((d) => d.id === pick.id)!;
  return {
    id: doc.id,
    text: doc.text,
    meta: doc.meta,
    reason: `Least certain of ${pool.size} unlabeled documents (margin ${pick.margin.toFixed(2)})`,
  };
}

/** [tool_2 compose] -> r8_2 (process 2): add/replace the newly labeled row with its feedback. */
export function composeTrainingSetUpdate(
  training: TrainingRow[],
  instance: InstanceRecord,
  label: string,
  feedback: FeedbackRecord,
): TrainingRow[] {
  const row: TrainingRow = {
    id: instance.id,
    text: instance.text,
    label,
    rationale: feedback.rationale,
    avoid: feedback.avoid,
    source: "teach",
  };
  return [...training.filter((r) => r.id !== instance.id), row];
}
