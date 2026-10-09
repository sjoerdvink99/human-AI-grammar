// model_4 translate (speech → text). Claude cannot hear audio, so this uses the browser's speech recognizer
// (Web Speech API). All speech-to-text in the app goes through this module.

interface SRResult { isFinal: boolean; 0: { transcript: string } }
interface SREvent { resultIndex: number; results: ArrayLike<SRResult> }
interface SR {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SREvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function ctor(): (new () => SR) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechSupported = () => ctor() !== null;

/**
 * model4Translate: a running recognizer that accumulates final text.
 * Keeps restarting while active, because browsers end recognition after silences.
 */
export class Model4Translate {
  private rec: SR | null = null;
  private active = false;
  finalText = '';
  interim = '';
  error: string | null = null;

  constructor(private onUpdate: (finalText: string, interim: string, newFinal?: string) => void, private lang = navigator.language || 'en-US') {}

  start() {
    const C = ctor();
    if (!C) {
      this.error = 'Speech recognition is not supported in this browser.';
      return;
    }
    this.active = true;
    this.finalText = '';
    this.interim = '';
    this.spawn(C);
  }

  private spawn(C: new () => SR) {
    const rec = new C();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = this.lang;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const t = r[0].transcript.trim();
          this.finalText = (this.finalText + ' ' + t).trim();
          this.onUpdate(this.finalText, '', t);
        } else interim += r[0].transcript;
      }
      this.interim = interim;
      if (interim) this.onUpdate(this.finalText, interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.error = 'Microphone / speech recognition permission denied.';
        this.active = false;
      }
    };
    rec.onend = () => {
      if (this.active) setTimeout(() => this.active && this.spawn(C), 250);
    };
    this.rec = rec;
    try {
      rec.start();
    } catch {
      /* already started */
    }
  }

  /** Stops and returns the transcript, including any pending interim words. */
  stop(): Promise<string> {
    this.active = false;
    return new Promise((resolve) => {
      const rec = this.rec;
      if (!rec) return resolve(this.finalText);
      const done = () => resolve((this.finalText + ' ' + this.interim).trim());
      rec.onend = done;
      setTimeout(done, 1200);
      try {
        rec.stop();
      } catch {
        done();
      }
    });
  }
}

/** Speak a question aloud (the app asks its questions by voice). */
export function speak(text: string) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}
