import { callModel, extractJson } from './llm.ts';
import { SPEECH_CODES, type SpeechCode, type Utterance } from './types.ts';

/** model_2 configuration: a language classification role, separate from model_1 (ASR). */
const SYSTEM = `You are a communication-behaviour classifier for nursing team simulations.
Assign exactly ONE code to each utterance from this closed set:
- information_sharing: reporting observations, vital signs, history, status updates, handover content
- task_allocation: directing, delegating or claiming a task ("Bea, can you get the obs?", "I'll do the IV")
- questioning: asking a teammate for information or clarification
- acknowledgement: confirming, repeating back, closed-loop replies ("Done", "Okay, oxygen is on at 4 litres")
- escalation: calling for help, contacting a doctor/MET team, structured ISBAR escalation
- patient_communication: speaking to the patient or family (reassurance, explanation, consent)
Respond with JSON only: an array of {"id": string, "code": string}. No prose.`;

const BATCH = 40;

function buildPrompt(batch: Utterance[], speakers: Record<string, string>): string {
  const lines = batch.map((u) => ({ id: u.id, speaker: speakers[u.student] ?? u.student, text: u.text }));
  return `Classify each utterance (in time order) from the team's transcript.\n\n${JSON.stringify(lines, null, 1)}`;
}

function parseCodes(text: string): Map<string, SpeechCode> {
  const out = new Map<string, SpeechCode>();
  const arr = extractJson(text);
  if (!Array.isArray(arr)) return out;
  for (const item of arr) {
    const id = item?.id;
    const code = String(item?.code ?? '').trim().toLowerCase();
    // Enforce the closed set where the representation is produced.
    if (typeof id === 'string' && (SPEECH_CODES as readonly string[]).includes(code)) out.set(id, code as SpeechCode);
  }
  return out;
}

/**
 * model_2 [assign]: transcripts_1* → transcripts_1* + speech_codes_1*
 * Returns the utterances with `code` set (null if the model never produced a valid code).
 */
export async function assignSpeechCodes(
  utterances: Utterance[],
  speakers: Record<string, string>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ coded: Utterance[]; invalid: number }> {
  const codes = new Map<string, SpeechCode>();
  for (let i = 0; i < utterances.length; i += BATCH) {
    let pending = utterances.slice(i, i + BATCH);
    for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
      try {
        const got = parseCodes(await callModel({ system: SYSTEM, prompt: buildPrompt(pending, speakers) }));
        got.forEach((c, id) => codes.set(id, c));
      } catch (e) {
        console.warn('[model_2] coding batch failed', (e as Error).message);
      }
      pending = pending.filter((u) => !codes.has(u.id));
    }
    onProgress?.(Math.min(i + BATCH, utterances.length), utterances.length);
  }
  const coded = utterances.map((u) => ({ ...u, code: codes.get(u.id) ?? null }));
  return { coded, invalid: coded.filter((u) => !u.code).length };
}
