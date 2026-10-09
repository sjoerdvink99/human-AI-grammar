// Process 2, [model_2 assign]: draft_2 + reader_role_1 + relevant_traces_1 -> feedback_labels_1*
import { createHash } from 'node:crypto';
import { callModel } from './llm.js';
import { FEEDBACK_LABELS, READER_ROLE_NAMES, type FeedbackLabel, type ReaderRole, type Trace } from '../shared/types.js';

/** "classifies AI feedback when applicable": only the detailed audiences get labels. */
export function feedbackLabelsApply(role: ReaderRole): boolean {
  return role !== 'general_reader';
}

const SYSTEM = `You classify how an AI writing assistant contributed to a document, for a reader who reviews the writing process.
For each trace (a writer's prompt and the AI's response) choose exactly one label:
- generation: the AI wrote new content from scratch
- paraphrase: the AI reworded the writer's existing text
- polish: the AI fixed grammar, spelling, style or tone
- expansion: the AI elaborated or extended existing text
- summary: the AI condensed or summarized text
- ideation: the AI suggested ideas, outlines or directions
- critique: the AI gave feedback or evaluation on the writing
- other: none of the above
Reply with ONLY a JSON array: [{"id": "<trace id>", "label": "<label>"}], one entry per trace, nothing else.`;

export function traceKey(t: Trace): string {
  const response = t.insertedOutput ?? t.discarded[0] ?? t.earlierGenerations[0] ?? '';
  return createHash('sha1').update(`${t.prompt}\u0000${response}`).digest('hex').slice(0, 16);
}

export function parseLabels(raw: string, ids: string[]): Record<string, FeedbackLabel> {
  const json = raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1);
  const arr = JSON.parse(json) as { id?: unknown; label?: unknown }[];
  if (!Array.isArray(arr)) throw new Error('model_2: not an array');
  const out: Record<string, FeedbackLabel> = {};
  for (const e of arr) {
    if (typeof e.id !== 'string' || !ids.includes(e.id)) continue;
    const label = String(e.label).toLowerCase().trim();
    // enforce the fixed category set where the representation is produced
    out[e.id] = (FEEDBACK_LABELS as readonly string[]).includes(label) ? (label as FeedbackLabel) : 'other';
  }
  return out;
}

export async function assignFeedbackLabels(
  draftText: string,
  role: ReaderRole,
  traces: Trace[],
  cache: Record<string, FeedbackLabel>,
): Promise<Record<string, FeedbackLabel>> {
  const result: Record<string, FeedbackLabel> = {};
  if (!feedbackLabelsApply(role)) return result;
  const todo = traces.filter((t) => {
    const hit = cache[traceKey(t)];
    if (hit) result[t.id] = hit;
    return !hit;
  });
  if (!todo.length) return result;
  const payload = todo.map((t) => ({
    id: t.id,
    prompt: t.prompt,
    ai_response: t.insertedOutput ?? t.discarded[0] ?? t.earlierGenerations[0] ?? '',
  }));
  const user = `Reader: ${READER_ROLE_NAMES[role]}\n<document>\n${draftText.slice(0, 12000)}\n</document>\n<traces>\n${JSON.stringify(payload, null, 1)}\n</traces>`;
  const ids = todo.map((t) => t.id);
  let labels: Record<string, FeedbackLabel> = {};
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      labels = parseLabels(await callModel({ role: 'model_2', system: SYSTEM, user }), ids);
      break;
    } catch (e) {
      console.warn('model_2 output invalid, retrying', e);
    }
  }
  for (const t of todo) {
    const label = labels[t.id] ?? 'other';
    result[t.id] = label;
    if (labels[t.id]) cache[traceKey(t)] = label;
  }
  return result;
}
