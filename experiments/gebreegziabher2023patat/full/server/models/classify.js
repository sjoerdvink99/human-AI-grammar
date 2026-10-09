// model_3 — pre-trained language model used as a few-shot text classifier (process 9).
import { callLanguageModelJSON } from './provider.js';

const BATCH = 50;

/**
 * model_3 assign: predict one code (or none) per review from the current annotations.
 * Output is validated: only codes from the codebook (or "none") are accepted.
 * @returns {Promise<Map<string,string|null>>} reviewId -> codeId|null
 */
export async function predictCodesWithLM({ reviews, codes, annotations }) {
  const nameToId = new Map(codes.map((c) => [c.name.toLowerCase(), c.id]));
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const examples = annotations
    .filter((a) => a.label > 0)
    .slice(-40)
    .map((a) => ({ text: byId.get(a.reviewId)?.text, code: codes.find((c) => c.id === a.codeId)?.name }))
    .filter((e) => e.text && e.code);

  const codebookText = codes.map((c) => `- ${c.name}${c.description ? `: ${c.description}` : ''}`).join('\n');
  const exampleText = examples.map((e) => `[${e.code}] ${e.text}`).join('\n');
  const result = new Map();

  const batches = [];
  for (let i = 0; i < reviews.length; i += BATCH) batches.push(reviews.slice(i, i + BATCH));

  const runBatch = async (batch) => {
    const items = batch.map((r, i) => `${i + 1}. ${r.text.replace(/\s+/g, ' ')}`).join('\n');
    const prompt = `You are assisting a qualitative researcher with thematic coding.

Codebook (the only allowed codes):
${codebookText}

Examples the researcher has already coded:
${exampleText || '(none)'}

Assign each numbered text below the single most fitting code from the codebook, or "none" if no code fits.
Respond with only a JSON object mapping each item number to a code name, e.g. {"1": "${codes[0]?.name ?? 'code'}", "2": "none"}.

Texts:
${items}`;
    const value = await callLanguageModelJSON(prompt, (v) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('expected object');
      return v;
    });
    batch.forEach((r, i) => {
      const name = String(value[String(i + 1)] ?? 'none').toLowerCase().trim();
      result.set(r.id, nameToId.get(name) ?? null); // anything outside the codebook becomes "none"
    });
  };

  // a few batches in parallel
  for (let i = 0; i < batches.length; i += 3) await Promise.all(batches.slice(i, i + 3).map(runBatch));
  return result;
}
