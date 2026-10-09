import type { Match, Note, Region } from '../types';

export const notesIn = (notes: Note[], r: Region) =>
  notes.filter((n) => n.end > r.start && n.start < r.end);

function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/** Duration-weighted pitch contour sampled every 0.1 s, relative to its median. */
function contour(notes: Note[]): { seq: number[]; med: number } {
  const seq: number[] = [];
  for (const n of notes) {
    const k = Math.max(1, Math.round((n.end - n.start) / 0.1));
    for (let i = 0; i < k; i++) seq.push(n.midi);
  }
  const med = seq.length ? median(seq) : 0;
  return { seq: seq.map((m) => m - med), med };
}

function dtw(a: number[], b: number[]): number {
  const n = a.length, m = b.length;
  const band = Math.max(Math.abs(n - m) + 5, Math.ceil(Math.max(n, m) * 0.25));
  let prev = new Float64Array(m + 1).fill(Infinity);
  let cur = new Float64Array(m + 1);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(Infinity);
    const jc = Math.round((i * m) / n);
    for (let j = Math.max(1, jc - band); j <= Math.min(m, jc + band); j++) {
      const d = Math.abs(a[i - 1] - b[j - 1]) % 12;
      const c = Math.min(d, 12 - d, 4); // octave-tolerant
      cur[j] = c + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m] / (n + m);
}

/**
 * P3 tool_1 match: query_region_1 + regions_1 + reference_notes_1 → matched_regions_1.
 * Transposition-invariant DTW over pitch contours; duration ratio penalised.
 */
export function matchRegions(query: Region, regions: Region[], notes: Note[], minSimilarity = 0.45): Match[] {
  const q = contour(notesIn(notes, query));
  if (q.seq.length < 3) return [];
  const qDur = query.end - query.start;
  const out: Match[] = [];
  for (const r of regions) {
    if (r.id === query.id) continue;
    const c = contour(notesIn(notes, r));
    if (c.seq.length < 3) continue;
    const cost = dtw(q.seq, c.seq);
    const ratio = Math.min(qDur, r.end - r.start) / Math.max(qDur, r.end - r.start);
    const similarity = Math.exp(-cost * 1.5) * Math.sqrt(ratio);
    if (similarity >= minSimilarity) out.push({ regionId: r.id, similarity, transpose: Math.round(c.med - q.med) });
  }
  return out.sort((a, b) => b.similarity - a.similarity);
}
