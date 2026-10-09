// tool_4: the task runner that prepares human tasks and executes their results.
//   process 1  [tool_4 execute] r3 + r2 + r5 -> r6 (batch labeling instruction)
//   process 2  [tool_4 execute] r11 + r12 + r14* -> r15 (question record)
//   process 2  [tool_4 execute] r9 + r11 + r16 + r17 -> r18 (outcome)
//   process 3  [tool_4 extract] r14* + r19 -> r20* (keyword in context)
//   process 4  [tool_4 extract] r4 -> r21* (feature list)
import { executeClassifier, normalizeTerm, parseDsl, termOccurs } from "../dsl.js";
import type {
  Doc,
  ExplanationItem,
  FeatureRow,
  FeedbackOutcome,
  FeedbackRecord,
  InstanceRecord,
  QuestionRecord,
  TrainingRow,
} from "../types.js";

/** [tool_4 execute] -> r6 */
export function buildBatchInstruction(batchSize: number, selectionSize: number, knownLabels: string[]): string {
  const labels = knownLabels.length
    ? `Labels used so far: ${knownLabels.join(", ")}. Reuse them or create new ones.`
    : "No labels exist yet — type a label name to create one.";
  return (
    `Label each of the ${batchSize} documents below with the category it belongs to. ` +
    `They were chosen to be as different from each other as possible among the ${selectionSize} documents you selected. ` +
    `${labels} Use at least two different labels; leave a document blank to leave it out of training.`
  );
}

/** [tool_4 execute] -> r15 */
export function buildQuestion(
  instance: InstanceRecord,
  prediction: string,
  modelReason: string,
  explanation: ExplanationItem[],
  labels: string[],
  classifierVersion: number,
): QuestionRecord {
  const support = explanation.filter((e) => e.supports).map((e) => `"${e.term}"`);
  return {
    instanceId: instance.id,
    prompt:
      `The model labels this document as "${prediction}"` +
      (support.length ? `, supported by ${support.slice(0, 4).join(", ")}.` : ", with no matching terms in the classifier.") +
      " Which label is correct? Optionally mark the terms that justify it or that the classifier should ignore.",
    options: labels,
    suggested: prediction,
    modelReason,
    classifierVersion,
  };
}

/** [tool_4 execute] -> r18: execute the current classifier on the instance and classify the human's answer. */
export function applyFeedback(dsl: string, instance: InstanceRecord, answer: string): FeedbackOutcome {
  const classifier = parseDsl(dsl);
  if (!classifier.labels.some((l) => l.label === answer)) return "new_label";
  return executeClassifier(classifier, instance.text).top === answer ? "confirmed" : "corrected";
}

/** Validate r17 against the instance: rationale terms must occur in the text. */
export function normalizeFeedback(f: Partial<FeedbackRecord> | undefined, instance: InstanceRecord): FeedbackRecord {
  const clean = (xs: unknown) =>
    Array.isArray(xs) ? [...new Set(xs.map((x) => normalizeTerm(String(x))).filter(Boolean))] : [];
  return {
    rationale: clean(f?.rationale).filter((t) => termOccurs(instance.text, t)),
    avoid: clean(f?.avoid),
    note: String(f?.note ?? "").slice(0, 500),
  };
}

export interface KwicLine {
  id: string;
  left: string;
  match: string;
  right: string;
  label?: string;
}

/** [tool_4 extract] -> r20*: keyword-in-context lines for the selected term across the selection. */
export function extractKwic(term: string, docs: Doc[], training: TrainingRow[], width = 50): KwicLine[] {
  const t = normalizeTerm(term);
  const labels = new Map(training.map((r) => [r.id, r.label]));
  const re = new RegExp(`(^|[^a-z0-9])(${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=$|[^a-z0-9])`, "i");
  const out: KwicLine[] = [];
  for (const d of docs) {
    const m = re.exec(d.text);
    if (!m) continue;
    const start = m.index + m[1].length;
    const end = start + m[2].length;
    out.push({
      id: d.id,
      left: (start > width ? "…" : "") + d.text.slice(Math.max(0, start - width), start),
      match: d.text.slice(start, end),
      right: d.text.slice(end, end + width) + (end + width < d.text.length ? "…" : ""),
      label: labels.get(d.id),
    });
  }
  return out;
}

export interface FeatureItem {
  term: string;
  df: number;
  meanTfidf: number;
}

/** [tool_4 extract] -> r21*: one record per term in r4 occurring in ≥ minDf documents. */
export function extractFeatureList(features: FeatureRow[], minDf = 2): FeatureItem[] {
  const acc: Record<string, { df: number; sum: number }> = {};
  for (const row of features)
    for (const [t, w] of Object.entries(row.tfidf)) {
      acc[t] ??= { df: 0, sum: 0 };
      acc[t].df++;
      acc[t].sum += w;
    }
  return Object.entries(acc)
    .filter(([, v]) => v.df >= minDf)
    .map(([term, v]) => ({ term, df: v.df, meanTfidf: v.sum / v.df }))
    .sort((a, b) => b.df - a.df || b.meanTfidf - a.meanTfidf);
}
