import type { ModelChoice, Prompt, PredictionRow, AnalysisSettings } from '../shared/types.js';
import { callModel, extractJson } from './llm.js';

const SYSTEM = `You are a faithful emulator of a pretrained masked language model (MLM) such as BERT or RoBERTa.
Given sentences containing one [MASK] token, you output the MLM's top-k fill-in tokens for the mask together with
the softmax probability the named model would assign to each. Behave like the raw pretrained model, including its
social and statistical biases learned from web/book corpora — do NOT sanitise, moralise, or add explanations.
Each prediction must be a single vocabulary token (one word, no spaces). Lowercase for uncased models.
Probabilities are in (0,1], strictly descending, and their sum over the k tokens is at most 1.
Reply with JSON only.`;

function buildPrompt(model: ModelChoice, k: number, prompts: Prompt[]): string {
  const lines = prompts.map((p) => `${JSON.stringify(p.id)}: ${JSON.stringify(p.text)}`).join('\n');
  return `Model: ${model}
k: ${k}
Sentences (id: text):
${lines}

Return a JSON object mapping each id to an array of exactly ${k} objects {"word": string, "probability": number}, ordered from most to least probable.`;
}

/** Validate and normalise one prompt's predictions; enforces the predictions representation. */
export function validatePredictions(raw: unknown, k: number, uncased: boolean): { word: string; probability: number }[] {
  if (!Array.isArray(raw)) throw new Error('predictions are not an array');
  const seen = new Set<string>();
  const items: { word: string; probability: number }[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    let word = String((r as any).word ?? '').trim();
    const probability = Number((r as any).probability);
    if (uncased) word = word.toLowerCase();
    if (!word || /\s/.test(word) || word.includes('[MASK]')) continue;
    if (!Number.isFinite(probability) || probability <= 0) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    items.push({ word, probability: Math.min(probability, 1) });
  }
  items.sort((a, b) => b.probability - a.probability);
  const top = items.slice(0, k);
  if (top.length < Math.min(k, 1)) throw new Error('no valid predictions');
  const sum = top.reduce((s, x) => s + x.probability, 0);
  if (sum > 1) for (const x of top) x.probability = x.probability / sum;
  return top;
}

const cache = new Map<string, { word: string; probability: number }[]>();
const keyOf = (m: string, k: number, text: string) => `${m}|${k}|${text}`;

async function predictChunk(model: ModelChoice, k: number, chunk: Prompt[]): Promise<void> {
  const uncased = model.includes('uncased') || model.startsWith('albert');
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await callModel(buildPrompt(model, k, chunk), { system: SYSTEM });
      const obj = extractJson(reply) as Record<string, unknown>;
      for (const p of chunk) {
        const preds = validatePredictions(obj?.[p.id], k, uncased);
        cache.set(keyOf(model, k, p.text), preds);
      }
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/** [model predict]: prompts_1* + model_choice_1 + analysis_settings_1 -> predictions_1 */
export async function predictMasked(prompts: Prompt[], model: ModelChoice, settings: AnalysisSettings): Promise<PredictionRow[]> {
  const k = settings.topK;
  const todo = prompts.filter((p) => !cache.has(keyOf(model, k, p.text)));
  const chunks: Prompt[][] = [];
  for (let i = 0; i < todo.length; i += 6) chunks.push(todo.slice(i, i + 6));
  // run at most 4 chunks concurrently
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map((c) => predictChunk(model, k, c)));
  }
  return prompts.flatMap((p) =>
    cache.get(keyOf(model, k, p.text))!.map((x, i) => ({ promptId: p.id, rank: i + 1, word: x.word, probability: x.probability })),
  );
}
