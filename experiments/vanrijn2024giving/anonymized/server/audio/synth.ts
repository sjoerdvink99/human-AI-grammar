// Deterministic renderer for a validated Score -> raw audio samples (part of the model translate step's output, r5).
import type { Score, ScoreNote, Waveform } from '../../shared/types.ts';
import { SAMPLE_RATE } from './wav.ts';

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function osc(w: Waveform, phase: number): number {
  const p = phase - Math.floor(phase);
  switch (w) {
    case 'sine':
    case 'pad':
    case 'pluck':
      return Math.sin(2 * Math.PI * p);
    case 'triangle':
      return 4 * Math.abs(p - 0.5) - 1;
    case 'square':
      return p < 0.5 ? 0.6 : -0.6;
    case 'saw':
      return (2 * p - 1) * 0.7;
  }
}

function envelope(w: Waveform, t: number, len: number): number {
  const attack = w === 'pad' ? Math.min(0.4, len / 3) : w === 'pluck' ? 0.003 : 0.015;
  const release = w === 'pad' ? Math.min(0.5, len / 3) : 0.08;
  if (w === 'pluck') return Math.exp(-t * 5) * (t < attack ? t / attack : 1);
  if (t < attack) return t / attack;
  if (t > len - release) return Math.max(0, (len - t) / release);
  return w === 'pad' ? 0.8 : 0.85;
}

export function renderScore(score: Score): Float32Array {
  const secPerBeat = 60 / score.tempo;
  const total = Math.ceil(score.durationSec * SAMPLE_RATE) + SAMPLE_RATE; // 1s tail
  const out = new Float32Array(total);
  const voiceWave: Record<ScoreNote['voice'], Waveform> = { lead: score.lead, bass: score.bass, chord: score.chord };
  const voiceGain: Record<ScoreNote['voice'], number> = { lead: 0.35, bass: 0.3, chord: 0.15 };
  for (const n of score.notes) {
    const w = voiceWave[n.voice];
    const start = Math.floor(n.start * secPerBeat * SAMPLE_RATE);
    const lenSec = Math.max(0.05, n.dur * secPerBeat);
    const len = Math.floor(lenSec * SAMPLE_RATE);
    const hz = midiToHz(n.pitch);
    const g = voiceGain[n.voice] * n.vel;
    for (let i = 0; i < len && start + i < total; i++) {
      const t = i / SAMPLE_RATE;
      let s = osc(w, hz * t);
      if (w === 'pad') s = 0.6 * s + 0.4 * osc('sine', hz * 1.004 * t);
      out[start + i] += s * envelope(w, t, lenSec) * g;
    }
  }
  return out;
}
