import type { Note } from './types.ts';

interface Seq {
  notes: Note[];
  length: number;
}

/** Pitch sounding at each 16th step (-1 = rest). */
export function pitchGrid(m: Seq, length = m.length): number[] {
  const g = new Array(Math.max(1, length)).fill(-1);
  for (const n of m.notes) for (let t = n.start; t < n.start + n.duration && t < g.length; t++) g[t] = n.pitch;
  return g;
}

function onsetSet(m: Seq): Set<number> {
  return new Set(m.notes.map((n) => n.start));
}

function chroma(m: Seq): number[] {
  const c = new Array(12).fill(0);
  for (const n of m.notes) c[n.pitch % 12] += n.duration;
  return c;
}

function cosine(a: number[], b: number[]): number {
  let ab = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/**
 * Melodic distance in [0, 1] combining
 *  - pitch distance on the 16th grid (|Δpitch|/12 capped at 1, rest vs note = 1)   weight 0.5
 *  - rhythmic distance: Jaccard distance of onset positions                         weight 0.3
 *  - harmonic distance: 1 - cosine similarity of pitch-class profiles                weight 0.2
 */
export function melodyDistance(a: Seq, b: Seq): number {
  const len = Math.max(a.length, b.length, 1);
  const ga = pitchGrid(a, len);
  const gb = pitchGrid(b, len);
  let pd = 0;
  let count = 0;
  for (let t = 0; t < len; t++) {
    if (ga[t] < 0 && gb[t] < 0) continue;
    count++;
    pd += ga[t] < 0 || gb[t] < 0 ? 1 : Math.min(1, Math.abs(ga[t] - gb[t]) / 12);
  }
  const pitchD = count ? pd / count : 0;
  const oa = onsetSet(a);
  const ob = onsetSet(b);
  const inter = [...oa].filter((x) => ob.has(x)).length;
  const union = new Set([...oa, ...ob]).size;
  const rhythmD = union ? 1 - inter / union : 0;
  const harmD = 1 - cosine(chroma(a), chroma(b));
  return Math.min(1, Math.max(0, 0.5 * pitchD + 0.3 * rhythmD + 0.2 * harmD));
}

/** [tool match] — similarities: pairwise distance matrix (similarity = 1 - distance) */
export function similarityMatrix<T>(items: T[], dist: (a: T, b: T) => number): number[][] {
  const n = items.length;
  const d: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const v = dist(items[i], items[j]);
      d[i][j] = v;
      d[j][i] = v;
    }
  return d;
}
