import type { SpeechLabelEntry, Transcript } from '../types';
import { isSpeechLabel } from '../../shared/labels';

/**
 * [model assign] transcripts_1 -> speech_labels_1 (client side; the model call runs on the server).
 */
export async function requestSpeechLabels(transcripts: Transcript[]): Promise<SpeechLabelEntry[]> {
  if (transcripts.length === 0) return [];
  const res = await fetch('/api/speech-labels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: transcripts.map((t) => ({ utteranceId: t.utteranceId, speaker: t.speaker, text: t.text })),
    }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  const data = await res.json();
  const got = new Map<string, unknown>((data.labels ?? []).map((l: any) => [l.utteranceId, l.label]));
  // validate again on the client: every transcript gets a label from the fixed set
  return transcripts.map((t) => {
    const l = got.get(t.utteranceId);
    return { utteranceId: t.utteranceId, label: isSpeechLabel(l) ? l : 'undefined' };
  });
}
