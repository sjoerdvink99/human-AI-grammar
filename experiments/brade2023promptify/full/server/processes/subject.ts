/**
 * Process 1 — Subject ideation and Process 2 — Steer subject suggestions.
 */
import { callModelJson, ModelError } from '../providers/llm.js';
import type { SubjectHistory } from '../../shared/types.js';

const SUBJECT_SYSTEM =
  'You help people write prompts for text-to-image models. You describe SUBJECTS only: what is depicted ' +
  '(who/what, appearance, pose or action, setting, notable details). Never add art-style, medium, artist, ' +
  'lighting-technique or quality modifiers. Always answer with JSON {"suggestions": [string, string, string]}.';

/** Validates subject_suggestions: exactly three non-empty, distinct, single-line descriptions. */
export function checkSuggestions(v: unknown): string[] {
  const s = (v as { suggestions?: unknown })?.suggestions;
  if (!Array.isArray(s)) throw new ModelError('suggestions missing');
  const clean = [...new Set(s.map((x) => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (clean.length < 3) throw new ModelError('expected three suggestions');
  return clean.slice(0, 3).map((x) => x.replace(/[.]+$/, ''));
}

/** tool_1 compose: atomic_subject -> subject_query (zero-shot prompt). */
export function composeSubjectQuery(atomicSubject: string): string {
  return (
    `Subject: "${atomicSubject}"\n` +
    'Write three different, detailed descriptions of this subject for a text-to-image prompt. ' +
    'Each is one phrase of 15-30 words that keeps the subject recognisable and adds concrete visual detail ' +
    '(appearance, action, surroundings). No style modifiers. Return JSON {"suggestions": [...]}.'
  );
}

/** tool_1 compose: build subject_history from the query and model reply. */
export function composeHistory(prev: SubjectHistory, query: string, suggestions: string[]): SubjectHistory {
  return [...prev, { role: 'user', content: query }, { role: 'assistant', content: JSON.stringify({ suggestions }) }];
}

export async function extendSubject(atomicSubject: string) {
  const subjectQuery = composeSubjectQuery(atomicSubject);
  // model_1 expand~
  const subjectSuggestions = await callModelJson({ prompt: subjectQuery, system: SUBJECT_SYSTEM }, checkSuggestions);
  const subjectHistory = composeHistory([], subjectQuery, subjectSuggestions);
  return { subjectQuery, subjectSuggestions, subjectHistory };
}

/** steered_subject_query: instruction record */
export interface SteeredSubjectQuery {
  history: SubjectHistory;
  instruction: string;
}

/** tool_1 compose: serialise the record into a single-turn prompt for the CLI provider. */
export function renderSteeredQuery(q: SteeredSubjectQuery): string {
  const convo = q.history.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n');
  return (
    `Conversation so far:\n${convo}\n\nUSER: ${q.instruction}\n\n` +
    'Revise the three subject descriptions according to this latest request, keeping everything else from the ' +
    'conversation that still applies. Return JSON {"suggestions": [...]}.'
  );
}

export async function steerSubject(history: SubjectHistory, steeringInstruction: string) {
  const steeredSubjectQuery: SteeredSubjectQuery = { history, instruction: steeringInstruction };
  // model_1 modify~
  const subjectSuggestions = await callModelJson(
    { prompt: renderSteeredQuery(steeredSubjectQuery), system: SUBJECT_SYSTEM },
    checkSuggestions,
  );
  const subjectHistory = composeHistory(history, steeringInstruction, subjectSuggestions);
  return { steeredSubjectQuery, subjectSuggestions, subjectHistory };
}
