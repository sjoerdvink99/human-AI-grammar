// Process 1: r4* + r2 + r3 -> [model predict] -> r5, then [tool_2 assign] -> r6.
import { callModel } from "./model";
import { composePrompts } from "../shared/tool1";
import { assignLabels } from "../shared/tool2";
import type { Codebook, Dataset, ModelChoice, Prediction, Run, RowPrompt } from "../shared/types";

const SYSTEM =
  "You are a careful annotator. You label one text at a time following the codebook you are given. " +
  "Use only the labels listed. Calibrate confidence honestly: 0.9+ only when the text is unambiguous.";

interface RawPrediction {
  label: string;
  confidence: number;
  rationale: string;
}

function schemaFor(codebook: Codebook) {
  return {
    type: "object",
    properties: {
      label: { type: "string", enum: codebook.labels.map((l) => l.name) },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      rationale: { type: "string" },
    },
    required: ["label", "confidence", "rationale"],
    additionalProperties: false,
  };
}

/** Validates model output: label must be in the codebook (case-insensitive repair), confidence clamped. */
export function validatePrediction(raw: RawPrediction, codebook: Codebook): RawPrediction {
  const names = codebook.labels.map((l) => l.name);
  const label = names.find((n) => n === raw.label) ?? names.find((n) => n.toLowerCase() === String(raw.label).trim().toLowerCase());
  if (!label) throw new Error(`label "${raw.label}" is not in the codebook`);
  const c = Number(raw.confidence);
  if (!Number.isFinite(c)) throw new Error("confidence is not a number");
  return { label, confidence: Math.min(1, Math.max(0, c)), rationale: String(raw.rationale ?? "") };
}

async function predictRow(p: RowPrompt, model: ModelChoice, codebook: Codebook): Promise<RawPrediction> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callModel<RawPrediction>({ model, system: SYSTEM, prompt: p.prompt, schema: schemaFor(codebook) });
      return validatePrediction(raw, codebook);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

export async function runPrediction(
  dataset: Dataset,
  model: ModelChoice,
  codebook: Codebook,
  onProgress: (done: number) => void,
  concurrency = 4,
): Promise<Run> {
  const prompts = composePrompts(dataset, codebook); // [tool_1 compose] -> r4*
  const predictions: Prediction[] = new Array(prompts.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < prompts.length) {
      const i = next++;
      const row = dataset.rows[i];
      const base = {
        id: prompts[i].id,
        text: row[codebook.textColumn] ?? "",
        gold: codebook.goldColumn ? (row[codebook.goldColumn] ?? "") : "",
      };
      try {
        const r = await predictRow(prompts[i], model, codebook);
        predictions[i] = { ...base, ...r };
      } catch (e) {
        predictions[i] = { ...base, label: "(failed)", confidence: 0, rationale: "", error: String((e as Error).message ?? e) };
      }
      onProgress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, prompts.length) }, worker));
  return {
    id: `run-${Date.now()}`,
    createdAt: new Date().toISOString(),
    model,
    codebook,
    predictions,
    assessments: assignLabels(predictions), // [tool_2 assign] -> r6
  };
}
