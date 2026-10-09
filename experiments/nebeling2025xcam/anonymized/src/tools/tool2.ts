// tool_2 — [tool_2 translate] r8 (instruction audio) → r9 (instruction language).
// Speech-to-text through the browser's Web Speech API. The recogniser captures
// the microphone audio (r8) itself and returns the transcript (r9).
// Swap this module to use another recogniser (e.g. a local Whisper server).

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type Ctor = new () => SpeechRecognitionLike;

function getCtor(): Ctor | null {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && getCtor() !== null;
}

export interface TranscribeHandle {
  stop(): void;
}

/**
 * Start listening. `onInterim` receives partial transcripts while the user
 * speaks; `onFinal` receives the final transcript (r9). `onError` on failure.
 */
export function transcribe(opts: {
  lang?: string;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): TranscribeHandle | null {
  const C = getCtor();
  if (!C) {
    opts.onError('Speech recognition is not supported in this browser. Type the command instead.');
    return null;
  }
  const rec = new C();
  rec.lang = opts.lang ?? 'en-US';
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.continuous = false;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    opts.onInterim(finalText + interim);
  };
  rec.onerror = (e) => opts.onError(`Speech recognition error: ${e.error}`);
  rec.onend = () => {
    if (finalText.trim()) opts.onFinal(finalText.trim());
    opts.onEnd();
  };
  rec.start();
  return { stop: () => rec.stop() };
}
