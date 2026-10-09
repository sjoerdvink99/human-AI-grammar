import type { MonoSample, Note, PolySample } from './types.ts';
import { chromaOf } from './metrics.ts';
import { pitchGrid } from './similarity.ts';

export interface ComposeOptions {
  voiceCounts: number[]; // subset of [2, 3, 4]
  maxSnippets: number;
  /** strict: voices must occupy disjoint pitch ranges (no crossing). Default: no note collisions only. */
  separateRegisters: boolean;
}

/** Two melodies have overlapping notes when they sound the same pitch at the same 16th step. */
export function hasOverlappingNotes(a: MonoSample, b: MonoSample): boolean {
  const len = Math.max(a.length, b.length);
  const ga = pitchGrid(a, len);
  const gb = pitchGrid(b, len);
  for (let t = 0; t < len; t++) if (ga[t] >= 0 && ga[t] === gb[t]) return true;
  return false;
}

function disjointRanges(lower: MonoSample, upper: MonoSample): boolean {
  return Math.max(...lower.notes.map((n) => n.pitch)) < Math.min(...upper.notes.map((n) => n.pitch));
}

/**
 * [tool compose] — systematically enumerates stacks of 2–4 monophonic samples (ordered low → high
 * by mean pitch) in which no pair of voices has overlapping notes. When more combinations exist
 * than `maxSnippets`, an even, deterministic subsample over the enumeration is kept, split equally
 * across the requested voice counts.
 */
export function composePolyphonic(samples: MonoSample[], opts: ComposeOptions): PolySample[] {
  const sorted = [...samples].filter((s) => s.notes.length).sort((a, b) => meanPitch(a) - meanPitch(b));
  const n = sorted.length;
  const ok: boolean[][] = sorted.map((a, i) =>
    sorted.map((b, j) => j > i && !hasOverlappingNotes(a, b) && (!opts.separateRegisters || disjointRanges(a, b))),
  );
  const maxVoices = Math.max(...opts.voiceCounts);
  const byCount = new Map<number, number[][]>();
  const LIMIT = 20000;
  const full = (size: number) => (byCount.get(size)?.length ?? 0) >= LIMIT;
  const extend = (chain: number[]) => {
    const size = chain.length;
    if (size >= 2 && opts.voiceCounts.includes(size) && !full(size)) {
      if (!byCount.has(size)) byCount.set(size, []);
      byCount.get(size)!.push([...chain]);
    }
    if (size >= maxVoices || opts.voiceCounts.filter((c) => c > size).every(full)) return;
    for (let j = chain[size - 1] + 1; j < n; j++) {
      if (!chain.every((c) => ok[c][j])) continue;
      chain.push(j);
      extend(chain);
      chain.pop();
    }
  };
  for (let i = 0; i < n; i++) extend([i]);

  const counts = [...byCount.keys()].sort();
  const perCount = Math.floor(opts.maxSnippets / Math.max(1, counts.length));
  const out: PolySample[] = [];
  for (const c of counts) {
    const all = byCount.get(c)!;
    const take = Math.min(all.length, perCount);
    const step = all.length / Math.max(1, take);
    for (let t = 0; t < take; t++) {
      const chain = all[Math.floor(t * step)].map((i) => sorted[i]);
      out.push({
        id: `P${out.length + 1}`,
        voiceIds: chain.map((s) => s.id),
        voices: chain.map((s) => s.notes.map((x) => ({ ...x }))),
        length: Math.max(...chain.map((s) => s.length)),
      });
    }
  }
  return out;
}

function meanPitch(s: MonoSample) {
  return s.notes.reduce((a, n) => a + n.pitch, 0) / Math.max(1, s.notes.length);
}

/** One row of polyphonic_metrics */
export interface PolyMetrics {
  voices: number;
  density: number; // total notes per beat
  consonance: number; // share of sounding steps whose vertical intervals are all consonant
  parallelPerfects: number; // parallel fifths/octaves between voice pairs
  meanSpacing: number; // mean semitone gap between adjacent voices
  rhythmicIndependence: number; // share of onsets not shared by all voices
  pitchRange: number;
  chroma: number[];
}

export type PolyMetricKey = Exclude<keyof PolyMetrics, 'chroma'>;

export const POLY_METRIC_LABELS: Record<PolyMetricKey, string> = {
  voices: 'Number of voices',
  density: 'Note density (notes/beat)',
  consonance: 'Consonance',
  parallelPerfects: 'Parallel 5ths/8ves',
  meanSpacing: 'Mean voice spacing',
  rhythmicIndependence: 'Rhythmic independence',
  pitchRange: 'Pitch range (semitones)',
};

const CONSONANT = new Set([0, 3, 4, 5, 7, 8, 9]);

export function polyMetrics(p: PolySample): PolyMetrics {
  const grids = p.voices.map((v) => pitchGrid({ notes: v, length: p.length }));
  let sounding = 0,
    consonant = 0,
    spacingSum = 0,
    spacingCount = 0,
    parallels = 0;
  for (let t = 0; t < p.length; t++) {
    const ps = grids.map((g) => g[t]).filter((x) => x >= 0);
    if (ps.length >= 2) {
      sounding++;
      let ok = true;
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) if (!CONSONANT.has(Math.abs(ps[j] - ps[i]) % 12)) ok = false;
      if (ok) consonant++;
      const s = [...ps].sort((a, b) => a - b);
      for (let i = 1; i < s.length; i++) {
        spacingSum += s[i] - s[i - 1];
        spacingCount++;
      }
    }
    if (t > 0)
      for (let i = 0; i < grids.length; i++)
        for (let j = i + 1; j < grids.length; j++) {
          const [a0, a1, b0, b1] = [grids[i][t - 1], grids[i][t], grids[j][t - 1], grids[j][t]];
          if (a0 < 0 || a1 < 0 || b0 < 0 || b1 < 0 || a0 === a1 || b0 === b1) continue;
          const i0 = Math.abs(b0 - a0) % 12;
          const i1 = Math.abs(b1 - a1) % 12;
          if (i0 === i1 && (i0 === 0 || i0 === 7) && Math.sign(a1 - a0) === Math.sign(b1 - b0)) parallels++;
        }
  }
  const onsets = p.voices.map((v) => new Set(v.map((n) => n.start)));
  const allOnsets = new Set(onsets.flatMap((s) => [...s]));
  const shared = [...allOnsets].filter((o) => onsets.every((s) => s.has(o))).length;
  const allNotes: Note[] = p.voices.flat();
  const pitches = allNotes.map((n) => n.pitch);
  return {
    voices: p.voices.length,
    density: allNotes.length / Math.max(1, p.length / 4),
    consonance: sounding ? consonant / sounding : 1,
    parallelPerfects: parallels,
    meanSpacing: spacingCount ? spacingSum / spacingCount : 0,
    rhythmicIndependence: allOnsets.size ? 1 - shared / allOnsets.size : 0,
    pitchRange: pitches.length ? Math.max(...pitches) - Math.min(...pitches) : 0,
    chroma: chromaOf(allNotes),
  };
}

/** [tool extract] — polyphonic_metrics */
export function computePolyMetrics(ps: PolySample[]): Map<string, PolyMetrics> {
  return new Map(ps.map((p) => [p.id, polyMetrics(p)]));
}

/**
 * [tool match] — polyphonic_similarities: voice-aware distance. Each voice of A is matched to its
 * closest voice in B (and vice versa) using the monophonic distance matrix; the averaged match
 * distance (weight 0.7) is combined with a normalised metric-profile distance (weight 0.3).
 */
export function polySimilarityMatrix(
  ps: PolySample[],
  metrics: Map<string, PolyMetrics>,
  monoIndex: Map<string, number>,
  monoDist: number[][],
): number[][] {
  const keys: PolyMetricKey[] = ['voices', 'density', 'consonance', 'meanSpacing', 'rhythmicIndependence', 'pitchRange'];
  const ranges = keys.map((k) => {
    const vals = ps.map((p) => metrics.get(p.id)![k]);
    return [Math.min(...vals), Math.max(...vals)];
  });
  const vec = (p: PolySample) =>
    keys.map((k, i) => {
      const [lo, hi] = ranges[i];
      return hi > lo ? (metrics.get(p.id)![k] - lo) / (hi - lo) : 0;
    });
  const vecs = new Map(ps.map((p) => [p.id, vec(p)]));
  const md = (a: string, b: string) => {
    const i = monoIndex.get(a);
    const j = monoIndex.get(b);
    return i === undefined || j === undefined ? 1 : monoDist[i][j];
  };
  const n = ps.length;
  const d: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const A = ps[i].voiceIds;
      const B = ps[j].voiceIds;
      const ab = A.reduce((s, a) => s + Math.min(...B.map((b) => md(a, b))), 0) / A.length;
      const ba = B.reduce((s, b) => s + Math.min(...A.map((a) => md(a, b))), 0) / B.length;
      const va = vecs.get(ps[i].id)!;
      const vb = vecs.get(ps[j].id)!;
      const mdist = Math.sqrt(va.reduce((s, x, k) => s + (x - vb[k]) ** 2, 0) / keys.length);
      const v = 0.7 * ((ab + ba) / 2) + 0.3 * mdist;
      d[i][j] = v;
      d[j][i] = v;
    }
  return d;
}

/** shared_voice_links: edges between snippets that share at least one voice */
export interface VoiceLink {
  source: string;
  target: string;
  shared: string[];
}

export function sharedVoiceLinks(ps: PolySample[]): VoiceLink[] {
  const byVoice = new Map<string, string[]>();
  ps.forEach((p) => p.voiceIds.forEach((v) => byVoice.set(v, [...(byVoice.get(v) ?? []), p.id])));
  const links = new Map<string, VoiceLink>();
  for (const [voice, ids] of byVoice)
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const k = `${ids[i]}|${ids[j]}`;
        const l = links.get(k) ?? { source: ids[i], target: ids[j], shared: [] };
        l.shared.push(voice);
        links.set(k, l);
      }
  return [...links.values()];
}
