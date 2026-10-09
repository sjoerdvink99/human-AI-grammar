// One function per model operation in the design. Each builds its prompt only from the
// representations in the state preceding that step.
import { callModel } from "./llm";
import { validateEvaluations } from "../shared/tools";
import type {
  Criterion, Evaluation, ExperimentSpec, GenerationRequest, JudgeRequest, MetaVerdict, ModelName, SuggestRequest, TextItem,
} from "../shared/types";

/** [model_1 generate]~  r6 → r7 (and r32 → r33) */
export async function generateOutput(req: GenerationRequest): Promise<string> {
  const r = await callModel({ model: req.model, system: req.system, prompt: req.prompt });
  return r.text.trim();
}

const JUDGE_SYSTEM = `You are a strict, careful evaluator of AI-generated responses.
For each criterion you are given, score the response from 1 (very poor) to 5 (excellent) on that criterion only.
Give a short rationale (1-3 sentences) and quote up to 3 short exact spans copied verbatim from the response that support your judgement.
Quotes must be exact substrings of the response. If no span is relevant, return an empty list.`;

const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    evaluations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          criterionId: { type: "string" },
          score: { type: "integer", minimum: 1, maximum: 5 },
          rationale: { type: "string" },
          evidence: { type: "array", items: { type: "string" } },
        },
        required: ["criterionId", "score", "rationale", "evidence"],
      },
    },
  },
  required: ["evaluations"],
};

/** [model_2 evaluate]~  r8 → r9 (also r27 → r28, r34 → r35, r54 → r55) */
export async function judgeOutput(req: JudgeRequest, model: ModelName): Promise<Evaluation[]> {
  const prompt = `## Task given to the AI
${req.task}

## Input
${req.input || "(none)"}

## Response to evaluate
<<<RESPONSE
${req.output}
RESPONSE>>>

## Criteria
${req.criteria.map((c) => `- criterionId: ${c.id}\n  name: ${c.name}\n  definition: ${c.description}`).join("\n")}

Return one evaluation per criterion, using the given criterionId values.`;
  const r = await callModel({ model, system: JUDGE_SYSTEM, prompt, schema: JUDGE_SCHEMA });
  return validateEvaluations(req, (r.json as any)?.evaluations);
}

const SUGGEST_SCHEMA = {
  type: "object",
  properties: {
    criteria: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, description: { type: "string" } },
        required: ["name", "description"],
      },
    },
  },
  required: ["criteria"],
};

/** [model_2 generate]~  r17 → r18 */
export async function suggestCriteria(req: SuggestRequest, model: ModelName): Promise<Criterion[]> {
  const prompt = `A user is writing this prompt for an AI system:
"""
${req.task}
"""
They already evaluate outputs with these criteria:
${req.existing.length ? req.existing.map((c) => `- ${c.name}: ${c.description}`).join("\n") : "(none yet)"}

Suggest 3 to 6 additional evaluation criteria that are specific to this task, are not redundant with the existing ones,
and are each judgeable on a 1-5 scale from a single response. Give each a short name (max 4 words) and a one-sentence definition.`;
  const r = await callModel({
    model, system: "You help people define clear, non-overlapping evaluation criteria for LLM outputs.",
    prompt, schema: SUGGEST_SCHEMA,
  });
  const list = ((r.json as any)?.criteria ?? []) as any[];
  const existing = new Set(req.existing.map((c) => c.name.toLowerCase()));
  return list
    .filter((c) => c && typeof c.name === "string" && c.name.trim() && !existing.has(c.name.trim().toLowerCase()))
    .slice(0, 6)
    .map((c, i) => ({ id: `sug_${Date.now().toString(36)}_${i}`, name: c.name.trim(), description: String(c.description ?? "").trim() }));
}

/** Fixed semantic dimensions used as the "embedding" space for model_3. */
export const FEATURE_DIMENSIONS = [
  "is a question (vs. a statement or command)",
  "expresses negative emotion or frustration",
  "expresses positive emotion",
  "about billing, payments, refunds or money",
  "about shipping, delivery or logistics",
  "about accounts, login or security",
  "about a defective or broken product",
  "about software bugs or app behaviour",
  "asks for information or explanation",
  "requests an action to be taken",
  "technical complexity",
  "urgency",
];

const FEATURE_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, scores: { type: "array", items: { type: "number" } } },
        required: ["id", "scores"],
      },
    },
  },
  required: ["items"],
};

/** [model_3 translate]  r12 → r13. Texts → numeric vectors (one batch per call). */
export async function featurize(items: TextItem[], model: ModelName = "haiku"): Promise<Record<string, number[]>> {
  const prompt = `Rate each text on each of these ${FEATURE_DIMENSIONS.length} dimensions, from 0 (not at all) to 10 (very much).
Dimensions, in order:
${FEATURE_DIMENSIONS.map((d, i) => `${i + 1}. ${d}`).join("\n")}

Texts:
${items.map((it) => `[${it.id}] ${it.text.replace(/\s+/g, " ").slice(0, 800)}`).join("\n")}

Return, for every text id, a "scores" array of exactly ${FEATURE_DIMENSIONS.length} numbers in the order above.`;
  const r = await callModel({ model, system: "You convert texts into numeric feature vectors. Be consistent across texts.", prompt, schema: FEATURE_SCHEMA });
  const out: Record<string, number[]> = {};
  for (const it of ((r.json as any)?.items ?? []) as any[]) {
    if (!it || !items.some((x) => x.id === it.id) || !Array.isArray(it.scores)) continue;
    const v = FEATURE_DIMENSIONS.map((_, i) => Math.min(10, Math.max(0, Number(it.scores[i]) || 0)));
    out[it.id] = v;
  }
  return out;
}

const META_SCHEMA = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          criterionId: { type: "string" },
          agrees: { type: "boolean" },
          suggestedScore: { type: "integer", minimum: 1, maximum: 5 },
          reason: { type: "string" },
        },
        required: ["criterionId", "agrees", "suggestedScore", "reason"],
      },
    },
  },
  required: ["verdicts"],
};

/** [model_4 evaluate]~  r30 + r34 + r35 → r40. A second, independent model audits the judge. */
export async function metaJudge(
  spec: ExperimentSpec, req: JudgeRequest, evals: Evaluation[], model: ModelName = "sonnet",
): Promise<MetaVerdict[]> {
  const prompt = `You are auditing an automated judge in an experiment (${spec.configIds.length} configuration(s), ${spec.perCluster} input(s) per cluster).

## Task given to the AI
${req.task}

## Input
${req.input}

## Response
<<<RESPONSE
${req.output}
RESPONSE>>>

## The judge's evaluations
${req.criteria.map((c) => {
    const e = evals.find((x) => x.criterionId === c.id);
    return `- criterionId: ${c.id}\n  criterion: ${c.name} — ${c.description}\n  judge score: ${e?.score ?? "n/a"}/5\n  judge rationale: ${e?.rationale ?? "n/a"}`;
  }).join("\n")}

For each criterion, decide whether the judge's score is correct (agrees=true if you would give the same score or within 1 point and the rationale is sound).
Give the score you would assign and a one-sentence reason.`;
  const r = await callModel({ model, system: "You are a meticulous senior reviewer of LLM-as-a-judge evaluations.", prompt, schema: META_SCHEMA });
  const list = ((r.json as any)?.verdicts ?? []) as any[];
  return req.criteria.map((c) => {
    const v = list.find((x) => x?.criterionId === c.id);
    return {
      outputId: req.outputId, criterionId: c.id,
      agrees: Boolean(v?.agrees),
      suggestedScore: Math.min(5, Math.max(1, Math.round(Number(v?.suggestedScore) || 1))),
      reason: v ? String(v.reason ?? "") : "(no verdict returned)",
    };
  });
}
