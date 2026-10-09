// model_2 translate: r5 (instruction audio) → r6 (instruction language).
// Provider: the browser's speech-recognition model (Web Speech API). The Claude CLI cannot take audio,
// so this is the one model step not routed through the server's callModel(). Swap `transcribe` to change it.

type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
};

function ctor(): (new () => Rec) | undefined {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition) as (new () => Rec) | undefined;
}

export const speechSupported = () => !!ctor();

export interface Transcription {
  stop(): void;
}

/** Start listening; calls onPartial with interim text and onFinal once with the full transcript. */
export function transcribe(handlers: {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (msg: string) => void;
}): Transcription {
  const C = ctor();
  if (!C) {
    handlers.onError("Speech recognition is not supported in this browser.");
    return { stop() {} };
  }
  const rec = new C();
  rec.lang = navigator.language || "en-US";
  rec.interimResults = true;
  rec.continuous = true;
  let text = "";
  rec.onresult = (e) => {
    text = Array.from(e.results).map((r) => r[0].transcript).join(" ").trim();
    handlers.onPartial(text);
  };
  rec.onerror = (e) => handlers.onError(e.error);
  rec.onend = () => handlers.onFinal(text);
  rec.start();
  return { stop: () => rec.stop() };
}
