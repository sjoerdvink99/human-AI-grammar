import type { Melody, MonoSample, Note } from './types.ts';
import { melodyDistance } from './similarity.ts';

/** One row of music_metrics: computed musical characteristics for a sample */
export interface Metrics {
  noteCount: number;
  density: number; // notes per beat
  pitchRange: number; // semitones
  meanPitch: number;
  meanInterval: number; // mean absolute melodic interval
  stepRatio: number; // share of intervals <= 2 semitones
  rhythmVariety: number; // number of distinct note durations
  restRatio: number; // share of the time span without sounding note
  scaleFit: number; // share of note time within the best-fitting major/minor scale
  primerSimilarity: number; // 1 - distance to the primer
  movedNotes: number; // notes moved by constraint enforcement
  chroma: number[]; // duration-weighted pitch-class profile (sums to 1)
  key: string; // best-fitting key
}

export type NumericMetricKey = Exclude<keyof Metrics, 'chroma' | 'key'>;

export const METRIC_LABELS: Record<NumericMetricKey, string> = {
  noteCount: 'Note count',
  density: 'Note density (notes/beat)',
  pitchRange: 'Pitch range (semitones)',
  meanPitch: 'Mean pitch',
  meanInterval: 'Mean interval (semitones)',
  stepRatio: 'Stepwise motion ratio',
  rhythmVariety: 'Rhythmic variety',
  restRatio: 'Rest ratio',
  scaleFit: 'Scale fit',
  primerSimilarity: 'Similarity to primer',
  movedNotes: 'Notes moved by constraints',
};

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export function chromaOf(notes: Note[]): number[] {
  const c = new Array(12).fill(0);
  let total = 0;
  for (const n of notes) {
    c[n.pitch % 12] += n.duration;
    total += n.duration;
  }
  return total > 0 ? c.map((v) => v / total) : c;
}

export function bestKey(chroma: number[]): { key: string; fit: number } {
  let best = { key: 'C', fit: -1 };
  for (let root = 0; root < 12; root++) {
    for (const [scale, suffix] of [
      [MAJOR, ''],
      [MINOR, 'm'],
    ] as const) {
      const fit = scale.reduce((s, deg) => s + chroma[(root + deg) % 12], 0);
      if (fit > best.fit + 1e-9) best = { key: NAMES[root] + suffix, fit };
    }
  }
  return best;
}

export function melodyMetrics(notes: Note[], length: number, primer?: Melody, movedNotes = 0): Metrics {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const pitches = sorted.map((n) => n.pitch);
  const intervals = pitches.slice(1).map((p, i) => Math.abs(p - pitches[i]));
  const sounding = new Array(Math.max(1, length)).fill(false);
  for (const n of sorted) for (let t = n.start; t < n.start + n.duration && t < length; t++) sounding[t] = true;
  const chroma = chromaOf(sorted);
  const key = bestKey(chroma);
  const beats = Math.max(1, length / 4);
  return {
    noteCount: sorted.length,
    density: sorted.length / beats,
    pitchRange: pitches.length ? Math.max(...pitches) - Math.min(...pitches) : 0,
    meanPitch: pitches.length ? pitches.reduce((a, b) => a + b, 0) / pitches.length : 0,
    meanInterval: intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0,
    stepRatio: intervals.length ? intervals.filter((i) => i <= 2).length / intervals.length : 0,
    rhythmVariety: new Set(sorted.map((n) => n.duration)).size,
    restRatio: sounding.filter((s) => !s).length / sounding.length,
    scaleFit: Math.max(0, key.fit),
    primerSimilarity: primer ? 1 - melodyDistance({ notes: sorted, length }, primer) : 0,
    movedNotes,
    chroma,
    key: key.key,
  };
}

/** [tool extract] — music_metrics for every monophonic sample */
export function computeMetrics(samples: MonoSample[], primers: Map<number, Melody>): Map<string, Metrics> {
  const m = new Map<string, Metrics>();
  for (const s of samples) m.set(s.id, melodyMetrics(s.notes, s.length, primers.get(s.session), s.movedNotes));
  return m;
}
