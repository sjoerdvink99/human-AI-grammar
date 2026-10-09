// Model steps of the design. One prompt per operation, built only from the preceding state.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { callModel, extractJson } from './model.js';

// ---------- process 2: [model_1 generate]~  r10* + r11 + r9* + r12* + r7*  ->  r13* ----------

export interface SuggestInput {
  crops: string[]; // r10* data URLs (png)
  markedText: string; // r11
  labels: string[]; // r9*
  context: string[]; // r12*
  purposes: string[]; // r7*
}

export interface PurposeSuggestion {
  purpose: string;
  explanation: string;
}

const MODEL_1_SYSTEM = `You are the annotation-intent interpreter of a pen-based reading tool.
A reader has drawn ink marks on a document. You infer WHY they made the mark, phrased as a
reusable annotation purpose that could be applied to other passages of the same document.
Answer ONLY with JSON, no prose.`;

export async function suggestPurposes(input: SuggestInput): Promise<PurposeSuggestion[]> {
  let dir: string | undefined;
  const imgPaths: string[] = [];
  try {
    if (input.crops.length && process.env.MODEL_IMAGES !== 'off') {
      dir = await mkdtemp(path.join(tmpdir(), 'inkcrop-'));
      for (const [i, url] of input.crops.slice(0, 3).entries()) {
        const b64 = url.replace(/^data:image\/\w+;base64,/, '');
        const p = path.join(dir, `crop_${i}.png`);
        await writeFile(p, Buffer.from(b64, 'base64'));
        imgPaths.push(p);
      }
    }
    const prompt = `The reader's mark:
- Mark types (from stroke geometry): ${input.labels.join(', ') || 'unknown'}
- Marked text: """${input.markedText || '(no text directly under the mark)'}"""
- Surrounding context:
${input.context.map((c) => `  > ${c}`).join('\n') || '  (none)'}
${imgPaths.length ? `- Image crop(s) of the mark (use the Read tool to view them): ${imgPaths.join(', ')}` : ''}
- Purposes this reader already uses for other marks:
${input.purposes.map((p) => `  * ${p}`).join('\n') || '  (none yet)'}

Suggest exactly 3 distinct candidate purposes for this mark, most likely first. Each purpose is
a short imperative instruction (max 15 words) that another assistant could apply to find similar
passages, e.g. "Mark claims that lack supporting evidence". If an existing purpose fits, reuse
its wording as one candidate. Explanation: one sentence on why the mark suggests this.

Return JSON: {"suggestions":[{"purpose":"...","explanation":"..."}]}`;
    const reply = await callModel({ system: MODEL_1_SYSTEM, prompt, readDir: dir });
    return validateSuggestions(extractJson(reply));
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

export function validateSuggestions(raw: unknown): PurposeSuggestion[] {
  const list = (raw as { suggestions?: unknown })?.suggestions;
  if (!Array.isArray(list)) throw new Error('model_1 output missing "suggestions" array');
  const out = list
    .filter((s): s is PurposeSuggestion => typeof s?.purpose === 'string' && s.purpose.trim().length > 0)
    .map((s) => ({ purpose: s.purpose.trim().slice(0, 200), explanation: String(s.explanation ?? '').slice(0, 400) }));
  if (!out.length) throw new Error('model_1 returned no valid suggestions');
  return out.slice(0, 3);
}

// ---------- process 3: [model_2 generate]~  r3 + r4* + r2* + r14  ->  r15* ----------

export interface FindInput {
  fullText: string; // r3 (with [[page N]] markers)
  purpose: string; // r14
  sourceQuote: string; // the passage the reader originally marked (excluded from results)
  maxResults?: number;
}

export interface FoundPassage {
  quote: string;
  page: number;
  reason: string;
}

const MODEL_2_SYSTEM = `You are the annotation assistant of a pen-based reading tool. Given a
document and an annotation purpose written by the reader, you find OTHER passages in the document
that the reader would annotate for the same purpose. Quotes must be copied VERBATIM from the
document so they can be located. Answer ONLY with JSON, no prose.`;

export async function findPassages(input: FindInput): Promise<FoundPassage[]> {
  const max = Math.min(Math.max(input.maxResults ?? 8, 1), 20);
  const prompt = `Annotation purpose: "${input.purpose}"
The reader already annotated this passage (do not return it): """${input.sourceQuote}"""

Document (page markers look like [[page N]]):
<document>
${input.fullText}
</document>

Find up to ${max} other passages that fit the purpose. Each quote is a contiguous verbatim span
of 3-40 words from the document (no ellipses, keep original spelling). Give the page number from
the nearest preceding marker and a one-sentence reason. Return an empty list if nothing fits.

Return JSON: {"passages":[{"quote":"...","page":1,"reason":"..."}]}`;
  const reply = await callModel({ system: MODEL_2_SYSTEM, prompt });
  return validatePassages(extractJson(reply), max);
}

export function validatePassages(raw: unknown, max = 20): FoundPassage[] {
  const list = (raw as { passages?: unknown })?.passages;
  if (!Array.isArray(list)) throw new Error('model_2 output missing "passages" array');
  return list
    .filter((p) => typeof p?.quote === 'string' && p.quote.trim().split(/\s+/).length >= 2)
    .map((p) => ({
      quote: String(p.quote).trim(),
      page: Number.isFinite(Number(p.page)) ? Number(p.page) : 0,
      reason: String(p.reason ?? '').slice(0, 400),
    }))
    .slice(0, max);
}
