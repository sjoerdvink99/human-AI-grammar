// Process 3: (r3) -> [model_1 translate] -> r8 -> [model_2 extract] -> r9* -> [model_2 assign] -> r10*, r11* -> [tool compose] -> r12*
import { callModel } from './llm.ts';
import { composeSuggestions } from './tools.ts';
import { splitSentences, type Codebook, type Doc, type SalienceResult, type Suggestion } from '../shared/types.ts';

/** [model_1 translate]: r3 → r8 (one 0–1 score per sentence). Prompt built only from r3. */
export async function scoreSalience(document: Doc): Promise<SalienceResult> {
  const sentences = splitSentences(document.text);
  const numbered = sentences.map((s, i) => `${i + 1}. ${s.text}`).join('\n');
  const res = await callModel<{ scores: number[] }>({
    role: 'model_1',
    system:
      'You are a salience scorer for qualitative research. For each numbered sentence of a document, output a number between 0 and 1 for how much codeable substance it carries: 1 = a clear statement of experience, opinion, feeling, or problem; 0 = filler or pure background. Return exactly one score per sentence, in order.',
    prompt: `Document "${document.title}" has ${sentences.length} sentences:\n\n${numbered}\n\nReturn {"scores": [...]} with exactly ${sentences.length} numbers.`,
    schema: {
      type: 'object',
      properties: { scores: { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 } } },
      required: ['scores'],
    },
  });
  // validation: one score per sentence, clamped
  const salience = sentences.map((_, i) => {
    const v = Number(res.scores?.[i]);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v > 1 ? v / 100 : v)) : 0;
  });
  return { sentences, salience };
}

/** [model_2 extract]: r3 + r8 → r9* (verbatim spans). */
export async function extractSpans(document: Doc, s: SalienceResult): Promise<string[]> {
  const annotated = s.sentences.map((x, i) => `[salience ${s.salience[i].toFixed(2)}] ${x.text}`).join('\n');
  const res = await callModel<{ spans: string[] }>({
    role: 'model_2',
    system:
      'You are a qualitative coding assistant. Extract short passages (a clause or one sentence, max ~30 words) from the document that are worth coding. Copy each passage VERBATIM from the document text — do not paraphrase, fix, or join text across sentences. Prioritise sentences with high salience; skip those below 0.3. Return 3 to 12 spans.',
    prompt: `Document "${document.title}", one sentence per line with its salience score:\n\n${annotated}\n\nReturn {"spans": [...]} — each span must be an exact substring of a single line (without the [salience] prefix).`,
    schema: {
      type: 'object',
      properties: { spans: { type: 'array', items: { type: 'string' }, maxItems: 20 } },
      required: ['spans'],
    },
  });
  // validation: keep only spans that occur in r3
  return (res.spans ?? []).filter((x) => typeof x === 'string' && x.trim().length > 0);
}

/** [model_2 assign]: r3 + r9* → r10* (codes) + r11* (confidences). The codebook is the fixed category set. */
export async function assignCodes(document: Doc, codebook: Codebook, candidateSpans: string[]): Promise<{ spanCodes: string[]; spanConfidences: number[] }> {
  const ids = codebook.codes.map((c) => c.id);
  const categories = codebook.codes.map((c) => `- ${c.id}: ${c.name} — ${c.definition}`).join('\n');
  const list = candidateSpans.map((x, i) => `${i + 1}. "${x}"`).join('\n');
  const res = await callModel<{ assignments: { index: number; code: string; confidence: number }[] }>({
    role: 'model_2',
    system:
      'You are a qualitative coding assistant. Assign exactly one code from the allowed category set to each numbered passage, using the full document as context, and give your confidence (0–1) that the code applies. Use low confidence when no code fits well.',
    prompt: `Allowed codes:\n${categories}\n\nDocument "${document.title}":\n"""\n${document.text}\n"""\n\nPassages:\n${list}\n\nReturn {"assignments": [{"index": 1, "code": "...", "confidence": 0.8}, ...]} with one entry per passage.`,
    schema: {
      type: 'object',
      properties: {
        assignments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              index: { type: 'integer' },
              code: { type: 'string', enum: ids },
              confidence: { type: 'number', minimum: 0, maximum: 1 },
            },
            required: ['index', 'code', 'confidence'],
          },
        },
      },
      required: ['assignments'],
    },
  });
  const spanCodes: string[] = candidateSpans.map(() => '');
  const spanConfidences: number[] = candidateSpans.map(() => 0);
  for (const a of res.assignments ?? []) {
    const i = Number(a.index) - 1;
    if (i < 0 || i >= candidateSpans.length) continue;
    if (!ids.includes(a.code)) continue; // enforce the fixed category set
    spanCodes[i] = a.code;
    spanConfidences[i] = Number(a.confidence);
  }
  return { spanCodes, spanConfidences };
}

export type PipelineStage = 'translate' | 'extract' | 'assign' | 'compose' | 'done';

export async function suggestCodes(
  document: Doc,
  codebook: Codebook,
  onStage: (stage: PipelineStage, data?: unknown) => void = () => {},
): Promise<{ salience: SalienceResult; suggestions: Suggestion[] }> {
  onStage('translate');
  const salience = await scoreSalience(document);
  onStage('extract', { salience });
  const candidateSpans = await extractSpans(document, salience);
  onStage('assign', { candidateSpans });
  const { spanCodes, spanConfidences } = await assignCodes(document, codebook, candidateSpans);
  onStage('compose');
  const suggestions = composeSuggestions(document, codebook, candidateSpans, spanCodes, spanConfidences);
  onStage('done', { suggestions });
  return { salience, suggestions };
}
