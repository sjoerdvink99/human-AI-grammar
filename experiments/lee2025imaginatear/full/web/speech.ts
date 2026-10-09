// model_5 — speech transcription. Uses the browser's speech recognizer (Web Speech API) on the user's
// spoken request (*_audio) and returns the transcript (*_request). Where the browser has no recognizer,
// a text field stands in for the microphone so every flow stays reachable.
import { el } from './api';

type Rec = { lang: string; interimResults: boolean; maxAlternatives: number; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
const Ctor = (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;

export const speechAvailable = !!Ctor;

/** [model_5 translate] audio → language. Resolves with the transcript, or null if nothing was heard. */
export function transcribe(button?: HTMLElement): Promise<string | null> {
  if (!Ctor) return Promise.resolve(null);
  return new Promise((resolve) => {
    const r = new Ctor();
    r.lang = 'en-US'; r.interimResults = false; r.maxAlternatives = 1;
    let text: string | null = null;
    r.onresult = (e) => { text = Array.from(e.results).map((x) => x[0].transcript).join(' ').trim() || null; };
    r.onerror = () => {};
    r.onend = () => { button?.classList.remove('listening'); resolve(text); };
    button?.classList.add('listening');
    r.start();
  });
}

/**
 * A mic button plus typed fallback. `onText` receives the transcript (model_5 output).
 */
export function voiceInput(placeholder: string, onText: (t: string) => void, label = '🎤'): HTMLElement {
  const input = el('input', { placeholder: speechAvailable ? `${placeholder} (or tap 🎤)` : `${placeholder} (typed: no speech recognizer in this browser)` }) as HTMLInputElement;
  const send = () => { const t = input.value.trim(); if (t) { input.value = ''; onText(t); } };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  const mic = el('button', { title: 'Speak', onclick: async () => { const t = await transcribe(mic); if (t) { input.value = t; send(); } } }, label);
  if (!speechAvailable) mic.setAttribute('disabled', '');
  return el('div', { class: 'row' }, mic, input, el('button', { class: 'primary', onclick: send }, 'Send'));
}
