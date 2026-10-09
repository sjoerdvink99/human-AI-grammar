import { callModel } from './provider';
import { AXES, type EmbeddingAspect, type LlmMode } from '../src/shared/llm';

interface InRow { id: string; text: string }

const clip = (s: string, n = 600) => (s.length > n ? s.slice(0, n) + '…' : s);

/**
 * Process 8, model_2 translate: r1 rows + r22 aspect → r23 numeric vectors.
 * The model scores each row on the fixed axes of the chosen aspect, so vectors from different
 * batches share one coordinate system.
 */
export async function translateRows(rows: InRow[], aspect: EmbeddingAspect): Promise<Array<{ rowId: string; vector: number[] }>> {
  const axes = AXES[aspect];
  if (!axes) throw new Error(`unknown aspect ${aspect}`);
  const schema = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, scores: { type: 'array', items: { type: 'number' }, minItems: axes.length, maxItems: axes.length } },
          required: ['id', 'scores'],
        },
      },
    },
    required: ['items'],
  };
  const out = await callModel<{ items: Array<{ id: string; scores: number[] }> }>({
    step: 'P8 model_2 translate',
    system:
      'You turn short texts into numeric feature vectors. For each text, give one score from 0 to 1 per axis, in the axis order given, ' +
      'where 0 means the axis does not apply at all and 1 means it applies very strongly. Score every text independently. Return JSON only.',
    prompt:
      `Aspect: ${aspect}\nAxes (in order):\n${axes.map((a, i) => `${i + 1}. ${a}`).join('\n')}\n\nTexts:\n` +
      rows.map((r) => `[${r.id}] ${clip(r.text)}`).join('\n') +
      `\n\nReturn {"items":[{"id": "<id>", "scores": [${axes.length} numbers]}]} with one item per text id.`,
    schema,
  });
  const ids = new Set(rows.map((r) => r.id));
  const result: Array<{ rowId: string; vector: number[] }> = [];
  for (const it of out.items ?? []) {
    if (!ids.has(it.id) || !Array.isArray(it.scores) || it.scores.length !== axes.length) continue;
    const v = it.scores.map((x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0));
    result.push({ rowId: it.id, vector: v });
    ids.delete(it.id);
  }
  return result;
}

/**
 * Process 9, model_3 assign: r1 rows + r3 human labels + r25 mode → r26 labels.
 * The label set is the set of labels present in r3 (the design gives this step no schema).
 */
export async function llmAssign(
  rows: InRow[],
  examples: Array<{ text: string; label: string }>,
  labels: string[],
  mode: LlmMode,
): Promise<Array<{ rowId: string; label: string; note: string }>> {
  if (!labels.length) throw new Error('no labels: label some rows first');
  let shots: Array<{ text: string; label: string }> = [];
  if (mode === 'few-shot-3') {
    for (const l of labels) shots.push(...examples.filter((e) => e.label === l).slice(0, 3));
  } else if (mode === 'few-shot-all') {
    shots = examples.slice(0, 200);
  }
  const schema = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, label: { type: 'string', enum: labels }, rationale: { type: 'string' } },
          required: ['id', 'label', 'rationale'],
        },
      },
    },
    required: ['items'],
  };
  const out = await callModel<{ items: Array<{ id: string; label: string; rationale: string }> }>({
    step: `P9 model_3 assign (${mode})`,
    system:
      'You are a careful data annotator. Assign exactly one label from the allowed set to each text. ' +
      'Give a rationale of at most 12 words. Return JSON only.',
    prompt:
      `Allowed labels: ${labels.map((l) => JSON.stringify(l)).join(', ')}\n\n` +
      (shots.length ? `Labelled examples:\n${shots.map((s) => `- ${JSON.stringify(clip(s.text, 300))} => ${s.label}`).join('\n')}\n\n` : '') +
      `Texts to label:\n${rows.map((r) => `[${r.id}] ${clip(r.text)}`).join('\n')}\n\n` +
      'Return {"items":[{"id":"<id>","label":"<one allowed label>","rationale":"..."}]} with one item per text id.',
    schema,
  });
  const ids = new Set(rows.map((r) => r.id));
  const result: Array<{ rowId: string; label: string; note: string }> = [];
  for (const it of out.items ?? []) {
    // enforce the label set where r26 is produced, not only in the prompt
    if (!ids.has(it.id) || !labels.includes(it.label)) continue;
    result.push({ rowId: it.id, label: it.label, note: String(it.rationale ?? '').slice(0, 200) });
    ids.delete(it.id);
  }
  return result;
}
