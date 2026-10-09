import { callModel, extractJson } from './model.js';
import {
  SPEECH_LABELS,
  SPEECH_LABEL_HINTS,
  isSpeechLabel,
  type SpeechLabelRequestItem,
  type SpeechLabelResult,
} from '../shared/labels.js';

/** Prompt for [model assign]: transcripts_1 -> speech_labels_1. */
export function buildSpeechLabelPrompt(items: SpeechLabelRequestItem[]): string {
  const cats = SPEECH_LABELS.map((l) => `- ${l}: ${SPEECH_LABEL_HINTS[l]}`).join('\n');
  const lines = items.map((i) => JSON.stringify({ id: i.utteranceId, speaker: i.speaker, text: i.text })).join('\n');
  return `You label utterances from a demonstrated human-robot interaction with a speech-act category.
Assign exactly one category to each utterance, chosen ONLY from this list:
${cats}

Use "undefined" when no category clearly fits or the text is empty or garbled. Do not invent categories.

Utterances (one JSON object per line, in the order they were spoken):
${lines}

Reply with ONLY a JSON array, no prose, of the form:
[{"id": "<utterance id>", "label": "<category>"}]`;
}

/** Validates the model output: every id gets exactly one label from the fixed set. */
export function validateSpeechLabels(items: SpeechLabelRequestItem[], raw: unknown): SpeechLabelResult[] {
  const byId = new Map<string, string>();
  if (Array.isArray(raw)) {
    for (const r of raw) {
      if (r && typeof r === 'object' && typeof (r as any).id === 'string') byId.set((r as any).id, (r as any).label);
    }
  }
  return items.map((i) => {
    const l = byId.get(i.utteranceId);
    return { utteranceId: i.utteranceId, label: isSpeechLabel(l) ? l : 'undefined' };
  });
}

export async function assignSpeechLabels(items: SpeechLabelRequestItem[]): Promise<SpeechLabelResult[]> {
  const nonEmpty = items.filter((i) => i.text.trim().length > 0);
  let modelResults: SpeechLabelResult[] = [];
  if (nonEmpty.length > 0) {
    const reply = await callModel(buildSpeechLabelPrompt(nonEmpty));
    let parsed: unknown = [];
    try {
      parsed = extractJson(reply);
    } catch {
      parsed = [];
    }
    modelResults = validateSpeechLabels(nonEmpty, parsed);
  }
  const m = new Map(modelResults.map((r) => [r.utteranceId, r.label]));
  return items.map((i) => ({ utteranceId: i.utteranceId, label: m.get(i.utteranceId) ?? 'undefined' }));
}
