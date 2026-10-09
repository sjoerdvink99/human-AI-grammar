/** speech_labels: the fixed category set (label categorical). */
export const SPEECH_LABELS = [
  'greeting',
  'farewell',
  'question',
  'affirmative',
  'negative',
  'request',
  'instruction',
  'information',
  'acknowledgement',
  'undefined',
] as const;

export type SpeechLabel = (typeof SPEECH_LABELS)[number];

export const SPEECH_LABEL_HINTS: Record<SpeechLabel, string> = {
  greeting: 'opens the interaction (hello, hi, welcome)',
  farewell: 'closes the interaction (goodbye, see you)',
  question: 'asks for information',
  affirmative: 'yes / agreement / acceptance',
  negative: 'no / refusal / disagreement',
  request: 'asks the other party to do something or for help',
  instruction: 'directs the other party where to go or what to do',
  information: 'states a fact or gives an answer that is not just yes/no',
  acknowledgement: 'thanks, okay, got it',
  undefined: 'none of the above fits or the speech is unintelligible',
};

export function isSpeechLabel(x: unknown): x is SpeechLabel {
  return typeof x === 'string' && (SPEECH_LABELS as readonly string[]).includes(x);
}

export interface SpeechLabelRequestItem {
  utteranceId: string;
  speaker: 'human' | 'robot';
  text: string;
}

export interface SpeechLabelResult {
  utteranceId: string;
  label: SpeechLabel;
}
