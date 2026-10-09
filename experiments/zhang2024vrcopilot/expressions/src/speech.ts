// Audio model steps. The Claude CLI has no audio input/output, so:
//  - model_1 translate (speech → text) uses the browser's speech-recognition model (Web Speech API);
//  - model_4 translate (confirmation_text → confirmation_audio) uses the browser's speech synthesis.
// Swap these two functions to change the audio provider.

type Rec = any;

export function isRecognitionSupported(): boolean {
  const w = window as any;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface TranscribeHandle {
  stop: () => void;
}

/** model_1 translate: *_speech (audio) → *_command (language) */
export function transcribe(handlers: {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (msg: string) => void;
  onEnd: () => void;
}): TranscribeHandle {
  const w = window as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    handlers.onError('Speech recognition is not available in this browser. Type the command instead.');
    handlers.onEnd();
    return { stop() {} };
  }
  const rec: Rec = new Ctor();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = '';
  rec.onresult = (e: any) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    handlers.onInterim((finalText + ' ' + interim).trim());
  };
  rec.onerror = (e: any) => handlers.onError(`Speech recognition error: ${e.error}`);
  rec.onend = () => {
    if (finalText.trim()) handlers.onFinal(finalText.trim());
    handlers.onEnd();
  };
  rec.start();
  return { stop: () => rec.stop() };
}

/** model_4 translate: confirmation_text (language) → confirmation_audio (audio) */
export function speak(text: string): void {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}
