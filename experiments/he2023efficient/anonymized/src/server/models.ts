// Model steps of the design. One prompt per operation, built only from the representations in the preceding state.
import { callModel } from "./llm.ts";
import { DESCRIPTOR_HELP, normaliseProbs } from "../shared/tools.ts";
import { DESCRIPTOR_NAMES } from "../shared/types.ts";
import type { Dataset, Descriptors, Predictions, Round, View, ViewModel, ViewScore, ViewSpec } from "../shared/types.ts";

const descriptorList = DESCRIPTOR_NAMES.map((d) => `- ${d}: ${DESCRIPTOR_HELP[d]}`).join("\n");

/** model_2 train: r1 + r2 + r3 + r4* -> r5 (descriptor weights of a view-quality model).
 *  Training signal: the spec, and which views the human actually used in earlier rounds (history). */
export async function trainViewModel(input: {
  spec: ViewSpec;
  views: View[];
  history: Round[];
  datasetSummary: { rows: number; labelled: number; classes: string[] };
}): Promise<ViewModel> {
  const viewById = new Map(input.views.map((v) => [v.id, v]));
  const historyLines = input.history.length
    ? input.history.map((r) => {
        const used = r.usedViews.map((id) => `${id} ${JSON.stringify(viewById.get(id)?.descriptors ?? "n/a")}`);
        const unused = r.shownViews.filter((id) => !r.usedViews.includes(id));
        return `Round ${r.index}: focus=${r.spec.focus}; human brushed in [${used.join("; ")}]; shown but not used: [${unused.join(", ")}]; labelled ${r.labelledCount} points as "${r.label}".`;
      }).join("\n")
    : "No earlier rounds yet.";
  const out = await callModel<{ weights: Record<string, number>; rationale: string }>({
    role: "model_2 train",
    system:
      "You are a view-recommendation model for a visual data-labelling tool. You learn a linear scoring function over numeric view descriptors that predicts which 2-D scatterplots will help a human label data next. Return only the structured output.",
    prompt: `Learn weights (each between -1 and 1) for these view descriptors (all in 0..1):
${descriptorList}

Human's current view request:
- focus: ${input.spec.focus}
- target class: ${input.spec.targetClass ?? "none"}
- note: ${input.spec.note || "(none)"}

Dataset: ${input.datasetSummary.rows} rows, ${input.datasetSummary.labelled} labelled, classes: ${input.datasetSummary.classes.join(", ") || "none yet"}.

Training signal from earlier rounds (views the human worked in are positive examples):
${historyLines}

Descriptor ranges over the current candidate views:
${DESCRIPTOR_NAMES.map((d) => {
  const vals = input.views.map((v) => v.descriptors[d]);
  return `- ${d}: min ${Math.min(...vals).toFixed(2)}, max ${Math.max(...vals).toFixed(2)}`;
}).join("\n")}

Give a weight for every descriptor and a 1-2 sentence rationale.`,
    schema: {
      type: "object",
      properties: {
        weights: { type: "object", properties: Object.fromEntries(DESCRIPTOR_NAMES.map((d) => [d, { type: "number" }])), required: [...DESCRIPTOR_NAMES] },
        rationale: { type: "string" },
      },
      required: ["weights", "rationale"],
    },
  });
  const weights = {} as Descriptors;
  for (const d of DESCRIPTOR_NAMES) {
    const w = Number(out.weights?.[d]);
    weights[d] = isFinite(w) ? Math.max(-1, Math.min(1, w)) : 0;
  }
  return { weights, rationale: String(out.rationale ?? "") };
}

/** model_2 evaluate: r4* + r5 (+ r3) -> r6* (score per candidate view). */
export async function evaluateViews(input: { spec: ViewSpec; views: View[]; viewModel: ViewModel }): Promise<ViewScore[]> {
  const out = await callModel<{ scores: { viewId: string; score: number; reason: string }[] }>({
    role: "model_2 evaluate",
    system:
      "You are the scoring half of a view-recommendation model. Apply the given weights to each view's descriptors, adjust slightly for the human's note if relevant, and return a score in 0..1 per view. Return only the structured output.",
    prompt: `Weights (learned): ${JSON.stringify(input.viewModel.weights)}
Rationale: ${input.viewModel.rationale}
Human focus: ${input.spec.focus}; target class: ${input.spec.targetClass ?? "none"}; note: ${input.spec.note || "(none)"}

Candidate views (x|y and descriptors):
${input.views.map((v) => `${v.id}: ${JSON.stringify(v.descriptors)}`).join("\n")}

Score every view exactly once, using its exact viewId. Reason: max 15 words.`,
    schema: {
      type: "object",
      properties: {
        scores: {
          type: "array",
          items: {
            type: "object",
            properties: { viewId: { type: "string" }, score: { type: "number" }, reason: { type: "string" } },
            required: ["viewId", "score", "reason"],
          },
        },
      },
      required: ["scores"],
    },
  });
  // Validation: one score per known view, clamped to 0..1; fall back to the linear score if the model skipped a view.
  const got = new Map((out.scores ?? []).map((s) => [s.viewId, s]));
  return input.views.map((v) => {
    const s = got.get(v.id);
    if (s && isFinite(Number(s.score)))
      return { viewId: v.id, score: Math.max(0, Math.min(1, Number(s.score))), reason: String(s.reason ?? "") };
    const lin = DESCRIPTOR_NAMES.reduce((a, d) => a + input.viewModel.weights[d] * v.descriptors[d], 0);
    return { viewId: v.id, score: Math.max(0, Math.min(1, 0.5 + lin / 2)), reason: "(not scored by model; linear fallback)" };
  });
}

const CHUNK = 80;

/** model_1 train: r1 (with new labels from r12) -> r2 (new predictions).
 *  In-context classifier: labelled rows are the training set; the model predicts probabilities for unlabelled rows. */
export async function trainClassifier(input: { dataset: Dataset; previous: Predictions | null }): Promise<Predictions & { missing: number }> {
  const { dataset } = input;
  const classes = [...new Set(dataset.rows.map((r) => r.label).filter((l): l is string => !!l))].sort();
  if (classes.length < 2) throw new Error("model_1 train needs labelled rows from at least two classes");
  const fmt = (v: number) => Number(v.toPrecision(4));
  const rowLine = (r: Dataset["rows"][number]) => `${r.id},${dataset.features.map((f) => fmt(r.values[f])).join(",")}`;

  // training set: all labelled rows (capped per class to keep the context small)
  const perClass = Math.max(10, Math.floor(200 / classes.length));
  const train = classes.flatMap((c) => dataset.rows.filter((r) => r.label === c).slice(0, perClass));
  const trainBlock = `id,${dataset.features.join(",")},label\n` + train.map((r) => `${rowLine(r)},${r.label}`).join("\n");

  const unlabelled = dataset.rows.filter((r) => !r.label);
  const chunks: typeof unlabelled[] = [];
  for (let i = 0; i < unlabelled.length; i += CHUNK) chunks.push(unlabelled.slice(i, i + CHUNK));

  const probs: Record<string, number[]> = {};
  for (const r of dataset.rows) if (r.label) probs[r.id] = classes.map((c) => (c === r.label ? 1 : 0));

  const results = await Promise.all(
    chunks.map((chunk) =>
      callModel<{ predictions: { id: string; probs: number[] }[] }>({
        role: "model_1 train",
        system:
          "You are a classifier trained in context. Study the labelled training rows (numeric features), infer the decision boundaries between classes, then output calibrated class probabilities for each unlabelled row. Return only the structured output.",
        prompt: `Classes (probability order): ${JSON.stringify(classes)}

Labelled training rows:
${trainBlock}

Unlabelled rows to classify:
id,${dataset.features.join(",")}
${chunk.map(rowLine).join("\n")}

Return one entry per unlabelled row with its exact id and ${classes.length} probabilities summing to 1, in the class order above.`,
        schema: {
          type: "object",
          properties: {
            predictions: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string" }, probs: { type: "array", items: { type: "number" } } },
                required: ["id", "probs"],
              },
            },
          },
          required: ["predictions"],
        },
      }),
    ),
  );
  for (const res of results)
    for (const p of res.predictions ?? []) {
      const v = normaliseProbs(p.probs, classes.length);
      if (v && !(p.id in probs) && unlabelled.some((r) => r.id === p.id)) probs[p.id] = v;
    }

  // Rows the model skipped keep their previous prediction (re-mapped to the new class order) or a uniform one.
  let missing = 0;
  for (const r of unlabelled) {
    if (probs[r.id]) continue;
    missing++;
    const prev = input.previous?.probs[r.id];
    probs[r.id] = classes.map((c) => {
      const i = input.previous?.classes.indexOf(c) ?? -1;
      return prev && i >= 0 ? prev[i] : 1 / classes.length;
    });
    const s = probs[r.id].reduce((a, b) => a + b, 0) || 1;
    probs[r.id] = probs[r.id].map((x) => x / s);
  }
  return { classes, probs, version: (input.previous?.version ?? 0) + 1, missing };
}
