import type { Note } from '../shared/types.ts';
import { DEFAULT_BPM } from '../shared/midi.ts';

let ctx: AudioContext | null = null;
let active: { stop: () => void } | null = null;

/** Plays one or more voices with a simple triangle-wave synth. Calling again stops the previous playback. */
export function playVoices(voices: Note[][], bpm = DEFAULT_BPM, onEnd?: () => void): () => void {
  stopPlayback();
  ctx ??= new AudioContext();
  const c = ctx;
  const sec = 60 / bpm / 4;
  const t0 = c.currentTime + 0.05;
  const master = c.createGain();
  master.gain.value = 0.18 / Math.max(1, Math.sqrt(voices.length));
  master.connect(c.destination);
  let end = 0;
  voices.forEach((voice, vi) => {
    for (const n of voice) {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = vi === 0 && voices.length > 1 ? 'sine' : 'triangle';
      osc.frequency.value = 440 * 2 ** ((n.pitch - 69) / 12);
      const s = t0 + n.start * sec;
      const e = s + n.duration * sec;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(1, s + 0.01);
      g.gain.setValueAtTime(1, Math.max(s + 0.01, e - 0.04));
      g.gain.linearRampToValueAtTime(0, e);
      osc.connect(g).connect(master);
      osc.start(s);
      osc.stop(e + 0.02);
      end = Math.max(end, e);
    }
  });
  const timer = setTimeout(() => {
    active = null;
    onEnd?.();
  }, (end - c.currentTime) * 1000 + 100);
  const stop = () => {
    clearTimeout(timer);
    master.disconnect();
    active = null;
    onEnd?.();
  };
  active = { stop };
  return stop;
}

export function stopPlayback() {
  active?.stop();
}
