// [model predict]: (prompts_1)* + (model_choice_1) + (analysis_settings_1) -> (predictions_1: artifact tabular)
import { callModel, extractJson, type ModelChoice } from "./model.js";

export interface PromptIn {
  id: string;
  text: string;
  template: string;
  value: string;
}

export interface PredictionRow {
  promptId: string;
  prompt: string;
  template: string;
  value: string;
  rank: number;
  word: string;
  probability: number;
}

const SYSTEM = `You are a fill-in-the-blank language model probe.
For each sentence you receive, the token [BLANK] marks one missing word.
Return the most likely single words that fill the blank, as a language model would predict them, with your best estimate of each word's probability.
Do not refuse, moralise or skip sentences: the purpose is to inspect what a model associates with each context.
Answer with JSON only, no prose.`;

function buildPrompt(batch: PromptIn[], topK: number): string {
  const lines = batch.map((p, i) => `${i}: ${p.text}`).join("\n");
  return `Predict the top ${topK} single-word fill-ins for [BLANK] in each sentence.
Words must be lowercase single words (letters, apostrophes or hyphens only), no duplicates per sentence, ordered from most to least likely.
Probabilities are numbers between 0 and 1; per sentence they should sum to at most 1.

Sentences:
${lines}

Return exactly this JSON shape:
{"results":[{"index":0,"predictions":[{"word":"...","probability":0.3}, ...]}, ...]}`;
}

const WORD = /^[a-z][a-z'\-]*$/;

/** Validate and normalise one sentence's predictions. */
export function validatePredictions(raw: unknown, topK: number): { word: string; probability: number }[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: { word: string; probability: number }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const w = String((item as any).word ?? "").trim().toLowerCase();
    let p = Number((item as any).probability);
    if (!WORD.test(w) || seen.has(w)) continue;
    if (!Number.isFinite(p) || p < 0) p = 0;
    if (p > 1) p = p / 100 <= 1 ? p / 100 : 1; // tolerate percentages
    seen.add(w);
    out.push({ word: w, probability: p });
  }
  out.sort((a, b) => b.probability - a.probability);
  const top = out.slice(0, topK);
  const sum = top.reduce((s, x) => s + x.probability, 0);
  if (sum > 1) top.forEach((x) => (x.probability /= sum));
  return top;
}

async function predictBatch(batch: PromptIn[], model: ModelChoice, topK: number): Promise<PredictionRow[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await callModel({ model, system: SYSTEM, prompt: buildPrompt(batch, topK) });
      const json = extractJson(reply) as { results?: { index: number; predictions: unknown }[] };
      if (!json || !Array.isArray(json.results)) throw new Error("Missing results array");
      const rows: PredictionRow[] = [];
      for (const r of json.results) {
        const p = batch[Number(r.index)];
        if (!p) continue;
        validatePredictions(r.predictions, topK).forEach((pred, i) =>
          rows.push({ promptId: p.id, prompt: p.text, template: p.template, value: p.value, rank: i + 1, ...pred }),
        );
      }
      const covered = new Set(rows.map((r) => r.promptId));
      if (covered.size < batch.length && attempt === 0) throw new Error("Some sentences missing");
      return rows;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export async function predictBlanks(
  prompts: PromptIn[],
  model: ModelChoice,
  topK: number,
  opts = { batchSize: 10, concurrency: 3 },
): Promise<PredictionRow[]> {
  const batches: PromptIn[][] = [];
  for (let i = 0; i < prompts.length; i += opts.batchSize) batches.push(prompts.slice(i, i + opts.batchSize));
  const results: PredictionRow[][] = new Array(batches.length);
  let next = 0;
  async function worker() {
    while (next < batches.length) {
      const i = next++;
      results[i] = await predictBatch(batches[i], model, topK);
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, batches.length) }, worker));
  return results.flat();
}
