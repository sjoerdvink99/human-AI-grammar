import type { Transcript, Utterance } from '../types';

/**
 * Wraps the browser speech recognizer for one push-to-talk clip. The recognizer
 * listens to the same microphone audio while the clip is recorded.
 */
export class SpeechTranscriber {
  private rec: any = null;
  private finalText = '';
  private interim = '';
  private done: Promise<void> = Promise.resolve();

  static supported(): boolean {
    const w = window as any;
    return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  start(lang = 'en-US') {
    const w = window as any;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    this.finalText = '';
    this.interim = '';
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      let fin = '';
      let inter = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) fin += r[0].transcript;
        else inter += r[0].transcript;
      }
      this.finalText = fin;
      this.interim = inter;
    };
    this.done = new Promise((resolve) => {
      rec.onend = () => resolve();
      rec.onerror = () => resolve();
    });
    this.rec = rec;
    try {
      rec.start();
    } catch {
      /* already started */
    }
  }

  /** Stops listening and resolves with the recognized text. */
  async stop(): Promise<string> {
    if (!this.rec) return '';
    try {
      this.rec.stop();
    } catch {
      /* ignore */
    }
    await Promise.race([this.done, new Promise((r) => setTimeout(r, 1500))]);
    this.rec = null;
    return (this.finalText + ' ' + this.interim).trim();
  }
}

/**
 * [tool_3 translate] utterances_1 -> transcripts_1
 * Takes the recognizer output captured with each clip and produces one transcript per utterance.
 */
export function transcribeUtterances(utterances: Utterance[]): Transcript[] {
  return utterances.map((u) => ({
    utteranceId: u.id,
    speaker: u.speaker,
    t: u.tStart,
    text: normalize(u.recognized ?? ''),
  }));
}

function normalize(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
