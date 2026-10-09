// model_5 translate: *_audio (instruction audio) → *_request (instruction language).
// Claude cannot process audio, so this model step uses the browser's speech-recognition model
// (Web Speech API). Swap `startTranscription` for a server call to change providers.

type SR = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
};

export function speechAvailable(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startTranscription(handlers: { onPartial: (t: string) => void; onFinal: (t: string) => void; onError: (e: string) => void }): () => void {
  const w = window as unknown as Record<string, new () => SR>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    handlers.onError("Speech recognition is not available in this browser — type the request instead.");
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = navigator.language || "en-US";
  rec.interimResults = true;
  rec.continuous = false;
  let text = "";
  rec.onresult = (e) => {
    text = Array.from(e.results).map((r) => r[0].transcript).join(" ");
    handlers.onPartial(text);
  };
  rec.onerror = (e) => handlers.onError(`speech: ${e.error}`);
  rec.onend = () => handlers.onFinal(text.trim());
  rec.start();
  return () => rec.stop();
}
