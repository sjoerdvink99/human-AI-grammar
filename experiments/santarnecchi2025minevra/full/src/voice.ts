// tool_5 translate — VR speech-to-text interface. spoken_prompt_1 → prompt_1.
// Uses the browser's Web Speech API (available in Chromium-based browsers incl. Meta Quest Browser).

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

const Ctor = (window as unknown as Record<string, unknown>).SpeechRecognition ??
  (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

export const speechSupported = typeof Ctor === 'function';

export interface VoiceCallbacks {
  /** Live partial transcript while the user speaks. */
  interim(text: string): void;
  /** Final prompt_1. */
  final(text: string): void;
  error(message: string): void;
  end(): void;
}

let active: SpeechRecognitionLike | null = null;

export function translateSpeech(cb: VoiceCallbacks): () => void {
  if (!speechSupported) {
    cb.error('Speech recognition is not supported in this browser.');
    cb.end();
    return () => {};
  }
  active?.stop();
  const rec = new (Ctor as new () => SpeechRecognitionLike)();
  active = rec;
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    finalText = '';
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    cb.interim((finalText + interim).trim());
  };
  rec.onerror = (e) => cb.error(`Speech recognition error: ${e.error}`);
  rec.onend = () => {
    if (finalText.trim()) cb.final(finalText.trim());
    if (active === rec) active = null;
    cb.end();
  };
  rec.start();
  return () => rec.stop();
}
