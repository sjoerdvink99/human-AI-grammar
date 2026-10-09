// Model steps. One prompt per operation, built only from the representations in the preceding state.
//   process 1/2  [model train]  r3* + r8 (+ r9 previous, in process 2) -> r9 (artifact formal)
//   process 2    [model assign] r9 + r11 -> r12 (label categorical)
import { callModelJson } from "./llm.js";
import { normalizeLabel, parseDsl, printDsl, type Classifier } from "./dsl.js";
import type { InstanceRecord, TrainingRow } from "./types.js";

const DSL_SPEC = `The classifier language:
  label <name>          starts a block for one label (names: lowercase, digits, underscore)
    bias <number>       prior score of the label
    +<number> "<term>"  a word or short phrase (lowercase) whose presence adds weight to the label
    -<number> "<term>"  a term whose presence subtracts weight
A document's score for a label is bias + the sum of weights of the terms that occur in it
(case-insensitive whole-word phrase match); the label with the highest score wins.`;

const MAX_WEIGHT = 5;
const MAX_TERMS_PER_LABEL = 40;

/** Enforce the training set's constraints on r9, regardless of what the model wrote. */
export function enforceTrainingConstraints(c: Classifier, training: TrainingRow[]): Classifier {
  const labels = [...new Set(training.map((r) => r.label))];
  const avoid = new Set(training.flatMap((r) => r.avoid));
  const blocks = labels.map((label) => {
    const b = c.labels.find((x) => x.label === label) ?? { label, bias: 0, terms: [] };
    const terms = b.terms
      .filter((t) => !avoid.has(t.term) && t.weight !== 0)
      .map((t) => ({ term: t.term, weight: Math.max(-MAX_WEIGHT, Math.min(MAX_WEIGHT, t.weight)) }));
    return { label, bias: Math.max(-MAX_WEIGHT, Math.min(MAX_WEIGHT, b.bias)), terms };
  });
  // human rationale terms must count for their label
  for (const row of training)
    for (const term of row.rationale) {
      if (avoid.has(term)) continue;
      const b = blocks.find((x) => x.label === row.label)!;
      const t = b.terms.find((x) => x.term === term);
      if (!t) b.terms.push({ term, weight: 1.5 });
      else if (t.weight < 1) t.weight = 1.5;
    }
  for (const b of blocks) {
    b.terms.sort((x, y) => Math.abs(y.weight) - Math.abs(x.weight));
    b.terms = b.terms.slice(0, MAX_TERMS_PER_LABEL);
  }
  return { labels: blocks };
}

export interface TrainResult {
  dsl: string;
  notes: string;
}

/** [model train] -> r9 */
export async function modelTrain(training: TrainingRow[], previousDsl?: string): Promise<TrainResult> {
  const labels = [...new Set(training.map((r) => r.label))];
  const examples = training
    .map((r, i) => {
      const extra = [
        r.rationale.length ? `   justified by: ${r.rationale.map((t) => `"${t}"`).join(", ")}` : "",
        r.avoid.length ? `   must ignore: ${r.avoid.map((t) => `"${t}"`).join(", ")}` : "",
      ].filter(Boolean);
      return [`${i + 1}. [${r.label}] ${r.text.slice(0, 500)}`, ...extra].join("\n");
    })
    .join("\n");
  const prompt = `You learn a small, human-readable text classifier from labeled examples.

${DSL_SPEC}

Labels (use exactly these, one block each): ${labels.join(", ")}

Labeled training examples:
${examples}
${previousDsl ? `\nThe current classifier, to revise rather than rewrite from scratch:\n${previousDsl}\n` : ""}
Write a classifier that labels every training example correctly and generalises to similar unseen documents:
prefer general indicative words and short phrases over words that only fit one example, include terms
marked "justified by" for that example's label, never use terms marked "must ignore", weights between -5 and 5.

Reply with JSON only: {"dsl": "<classifier source, newline-separated>", "notes": "<one or two sentences on what changed and why>"}`;

  return callModelJson(prompt, (v) => {
    const obj = v as { dsl?: unknown; notes?: unknown };
    if (typeof obj.dsl !== "string") throw new Error('missing "dsl" string');
    const parsed = parseDsl(obj.dsl); // throws with a line number if invalid
    const enforced = enforceTrainingConstraints(parsed, training);
    return { dsl: printDsl(enforced), notes: typeof obj.notes === "string" ? obj.notes : "" };
  });
}

export interface AssignResult {
  label: string;
  reason: string;
}

/** [model assign] -> r12 */
export async function modelAssign(dsl: string, instance: InstanceRecord, labels: string[]): Promise<AssignResult> {
  const prompt = `You label documents using a classifier that was learned from a person's labels.

${DSL_SPEC}

Classifier:
${dsl}

Document:
"""${instance.text}"""

Choose the single best label from: ${labels.join(", ")}.
Follow the classifier's intent: when its terms clearly apply, agree with it; when they do not cover the
document, choose the label whose terms and meaning fit best.

Reply with JSON only: {"label": "<one of the labels>", "reason": "<one sentence>"}`;

  return callModelJson(prompt, (v) => {
    const obj = v as { label?: unknown; reason?: unknown };
    const label = normalizeLabel(String(obj.label ?? ""));
    if (!labels.includes(label)) throw new Error(`label must be one of ${labels.join(", ")}, got "${obj.label}"`);
    return { label, reason: typeof obj.reason === "string" ? obj.reason : "" };
  });
}
