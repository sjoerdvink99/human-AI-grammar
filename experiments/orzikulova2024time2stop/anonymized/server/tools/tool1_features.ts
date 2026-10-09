// tool_1: feature extraction.
//   process 1  [tool_1 extract] r3* + r2 -> r4 (document-term matrix)
//   process 2  [tool_1 extract] r3* + r8 + r9 -> r10 (unlabeled pool record)
import { executeClassifier, parseDsl } from "../dsl.js";
import type { Doc, FeatureRow, PoolRecord, TrainingRow } from "../types.js";

const STOP = new Set(
  (
    "a an and are as at be been but by can could did do does for from had has have how i i'm if in into is it it's its " +
    "just me my no not of on or our please so some than that the their them then there these they this to too up us " +
    "very was we were what when which who why will with would you your after again all also any because before every " +
    "even get got here more most much now only other out over same still such each few being am"
  ).split(" "),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'\-]*/g) ?? []).map((t) => t.replace(/'s$/, ""));
}

/** Unigrams and bigrams without stop words. */
export function terms(text: string): string[] {
  const toks = tokenize(text);
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    if (!STOP.has(toks[i]) && toks[i].length > 1) out.push(toks[i]);
    if (i + 1 < toks.length && !STOP.has(toks[i]) && !STOP.has(toks[i + 1])) out.push(`${toks[i]} ${toks[i + 1]}`);
  }
  return out;
}

/** [tool_1 extract] -> r4: TF-IDF document-term matrix over the selected documents. */
export function extractFeatures(docs: Doc[]): FeatureRow[] {
  const tf = docs.map((d) => {
    const counts: Record<string, number> = {};
    for (const t of terms(d.text)) counts[t] = (counts[t] ?? 0) + 1;
    return counts;
  });
  const df: Record<string, number> = {};
  for (const c of tf) for (const t of Object.keys(c)) df[t] = (df[t] ?? 0) + 1;
  const n = docs.length;
  return docs.map((d, i) => {
    const row: Record<string, number> = {};
    let norm = 0;
    for (const [t, c] of Object.entries(tf[i])) {
      const w = c * Math.log((1 + n) / (1 + df[t]) + 1);
      row[t] = w;
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    for (const t of Object.keys(row)) row[t] = row[t] / norm;
    return { id: d.id, tfidf: row };
  });
}

/** [tool_1 extract] -> r10: selected documents not yet in the training set, scored by the classifier. */
export function extractPool(selected: Doc[], training: TrainingRow[], dsl: string): PoolRecord {
  const labeled = new Set(training.map((r) => r.id));
  const classifier = parseDsl(dsl);
  const items = selected
    .filter((d) => !labeled.has(d.id))
    .map((d) => {
      const ex = executeClassifier(classifier, d.text);
      return { id: d.id, top: ex.top, margin: ex.margin };
    });
  return { size: items.length, items };
}
