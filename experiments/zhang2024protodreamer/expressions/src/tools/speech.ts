// human specify (audio recording) + tool_2 translate (speech → text).
// Recording uses MediaRecorder; transcription uses the browser's Web Speech API, which runs
// alongside the recording. Swap `startTranscriber` for a server STT to change the tool.

/* Minimal typings for the Web Speech API (not in lib.dom for all TS versions). */
interface SRResult { isFinal: boolean; 0: { transcript: string } }
interface SREvent { resultIndex: number; results: ArrayLike<SRResult> }
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

export const speechToTextAvailable = (): boolean => recognitionCtor() !== null;

export interface Recording {
  stop(): Promise<{ blob: Blob; durationMs: number }>;
}

export interface TranscriberCallbacks {
  onText(finalText: string, interim: string): void;
  onError(msg: string): void;
}

export async function startRecording(cb: TranscriberCallbacks, lang = "en-US"): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const started = Date.now();
  rec.start();

  let finalText = "";
  let stopped = false;
  const Ctor = recognitionCtor();
  let sr: SpeechRecognitionLike | null = null;
  if (Ctor) {
    sr = new Ctor();
    sr.continuous = true;
    sr.interimResults = true;
    sr.lang = lang;
    sr.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += (finalText ? " " : "") + r[0].transcript.trim();
        else interim += r[0].transcript;
      }
      cb.onText(finalText, interim);
    };
    sr.onerror = (e) => cb.onError(`Speech recognition: ${e.error}`);
    sr.onend = () => { if (!stopped) try { sr?.start(); } catch { /* already running */ } };
    sr.start();
  } else {
    cb.onError("This browser has no speech-to-text (try Chrome). The audio is still recorded; type the requirements below.");
  }

  return {
    stop: () =>
      new Promise((resolve) => {
        stopped = true;
        sr?.stop();
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          resolve({ blob: new Blob(chunks, { type: rec.mimeType }), durationMs: Date.now() - started });
        };
        rec.stop();
      }),
  };
}
