// [tool_5 translate]: spoken_prompt (audio) -> prompt (language), via the browser's speech recognizer.

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export function speechSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface SpeechSession {
  stop(): void;
}

/** Start listening. onText gets the running transcript; onDone fires with the final text. */
export function listen(onText: (text: string) => void, onDone: (text: string) => void, onError: (msg: string) => void): SpeechSession {
  const w = window as unknown as Record<string, new () => RecognitionLike>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  const rec = new Ctor();
  rec.lang = navigator.language || "en-US";
  rec.interimResults = true;
  rec.continuous = true;
  let text = "";
  rec.onresult = (e) => {
    text = Array.from(e.results)
      .map((r) => r[0].transcript)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    onText(text);
  };
  rec.onerror = (e) => onError(e.error === "not-allowed" ? "Microphone permission denied" : `Speech error: ${e.error}`);
  rec.onend = () => onDone(text);
  rec.start();
  return { stop: () => rec.stop() };
}
