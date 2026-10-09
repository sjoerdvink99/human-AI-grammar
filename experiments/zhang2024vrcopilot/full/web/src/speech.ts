// model_1 (speech-to-text) and model_4 (text-to-speech).
// Implemented with the browser Web Speech API; swap these two functions to change provider.

export interface ListenSession {
  /** Stop listening and resolve with the final transcript (empty if nothing was recognised). */
  stop(): Promise<string>;
}

const Recognition: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export const speechSupported = !!Recognition;

/** model_1 translate: microphone audio -> transcribed text. Push-to-talk session. */
export function transcribe(onInterim?: (text: string) => void): ListenSession {
  if (!Recognition) return { stop: async () => '' };
  const rec = new Recognition();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = true;
  let finalText = '';
  let interim = '';
  let ended = false;
  let resolveEnd: () => void = () => {};
  const endP = new Promise<void>((r) => (resolveEnd = r));
  rec.onresult = (e: any) => {
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript + ' ';
      else interim += r[0].transcript;
    }
    onInterim?.((finalText + interim).trim());
  };
  rec.onerror = () => {};
  rec.onend = () => { ended = true; resolveEnd(); };
  try { rec.start(); } catch { ended = true; resolveEnd(); }
  return {
    async stop() {
      if (!ended) {
        try { rec.stop(); } catch { /* already stopped */ }
        await Promise.race([endP, new Promise((r) => setTimeout(r, 2500))]);
      }
      return (finalText + interim).trim();
    },
  };
}

let muted = false;
export const setMuted = (m: boolean) => { muted = m; };

/** model_4 translate: confirmation_text -> confirmation_audio. */
export function speak(text: string): void {
  if (muted || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}
