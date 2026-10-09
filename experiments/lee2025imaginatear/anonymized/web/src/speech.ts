// model_5 translate: spoken instruction (audio) → transcript (language).
// Provider: the browser's Web Speech API (the Claude CLI cannot transcribe audio).
// Swap the provider by replacing startTranslateSpeech().

/* eslint-disable @typescript-eslint/no-explicit-any */
const Recognition: any = (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition;

export const speechSupported = () => Boolean(Recognition);

export interface SpeechSession {
  stop: () => void;
  result: Promise<string>;
}

export function startTranslateSpeech(onInterim: (text: string) => void): SpeechSession {
  const rec = new Recognition();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = true;
  let finalText = '';
  let latest = '';
  const result = new Promise<string>((resolve, reject) => {
    rec.onresult = (e: any) => {
      let interim = '';
      finalText = '';
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t;
        else interim += t;
      }
      latest = (finalText + ' ' + interim).trim();
      onInterim(latest);
    };
    rec.onerror = (e: any) => reject(new Error(`speech recognition: ${e.error}`));
    rec.onend = () => resolve(latest);
  });
  rec.start();
  return { stop: () => rec.stop(), result };
}
