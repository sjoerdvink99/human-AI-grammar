// tool_3: deterministic data processing — chunking, k-means clustering, counting over time.
import type { CountTable, PainPoint, Review, ReviewMetadata } from './types.ts';

/** Split a document into ~`target`-character chunks on paragraph/sentence boundaries. */
export function chunkText(text: string, target = 700): string[] {
  const paras = text.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  const push = () => { if (cur.trim()) chunks.push(cur.trim()); cur = ''; };
  for (const p of paras) {
    const pieces = p.length > target ? splitSentences(p) : [p];
    for (const piece of pieces) {
      if (cur && cur.length + piece.length + 1 > target) push();
      cur += (cur ? (pieces.length > 1 ? ' ' : '\n\n') : '') + piece;
    }
  }
  push();
  return chunks.length ? chunks : [text.slice(0, target)];
}

function splitSentences(t: string): string[] {
  return t.match(/[^.!?\n]+[.!?]*["')\]]*\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [t];
}

/** tool_3 decompose: reviews → review_chunks + review_metadata. */
export function chunkReviews(reviews: Review[]): { chunks: string[]; metadata: ReviewMetadata[] } {
  const chunks: string[] = [];
  const metadata: ReviewMetadata[] = [];
  for (const r of reviews) {
    const full = [r.title, r.text].filter(Boolean).join('. ');
    // group sentences into chunks of ~250 chars so each chunk carries one or two ideas
    const sentences = splitSentences(full).filter((s) => s.length > 2);
    let cur = '';
    const push = () => {
      if (cur.trim().length > 8) { chunks.push(cur.trim()); metadata.push({ reviewId: r.id, rating: r.rating, date: r.date }); }
      cur = '';
    };
    for (const s of sentences) {
      if (cur && cur.length + s.length > 250) push();
      cur += (cur ? ' ' : '') + s;
    }
    push();
  }
  return { chunks, metadata };
}

/** Deterministic PRNG so clustering is reproducible. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function dist2(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return s;
}

/** tool_3 assign: k-means (k-means++ init) → cluster_labels. */
export function kmeans(vectors: number[][], k: number, iters = 50, seed = 42): { labels: number[]; centroids: number[][] } {
  const n = vectors.length;
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  const centroids: number[][] = [vectors[Math.floor(rand() * n)].slice()];
  while (centroids.length < k) {
    const d = vectors.map((v) => Math.min(...centroids.map((c) => dist2(v, c))));
    const total = d.reduce((a, b) => a + b, 0);
    let r = rand() * total, idx = 0;
    for (; idx < n - 1; idx++) { r -= d[idx]; if (r <= 0) break; }
    centroids.push(vectors[idx].slice());
  }
  let labels = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vectors.map((v) => {
      let best = 0, bd = Infinity;
      centroids.forEach((c, j) => { const d = dist2(v, c); if (d < bd) { bd = d; best = j; } });
      return best;
    });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => labels[i] === j);
      if (!members.length) continue;
      centroids[j] = members[0].map((_, d) => members.reduce((s, m) => s + m[d], 0) / members.length);
    }
    if (!changed && it > 0) break;
  }
  return { labels, centroids };
}

/** Heuristic number of clusters for n chunks. */
export function chooseK(n: number) {
  return Math.max(2, Math.min(12, Math.round(Math.sqrt(n / 3))));
}

export type Granularity = 'day' | 'week' | 'month';

/** Bucket size that gives a readable trend for the covered date span. */
export function chooseGranularity(dates: string[]): Granularity {
  const ts = dates.map((d) => Date.parse(d)).filter(Number.isFinite);
  if (!ts.length) return 'month';
  const days = (Math.max(...ts) - Math.min(...ts)) / 86_400_000;
  return days <= 45 ? 'day' : days <= 365 ? 'week' : 'month';
}

function periodOf(date: string, g: Granularity): string {
  if (g === 'month') return date.slice(0, 7);
  if (g === 'day') return date.slice(0, 10);
  const d = new Date(date.slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // Monday of that week
  return d.toISOString().slice(0, 10);
}

function fillPeriods(sorted: string[], g: Granularity): string[] {
  if (g === 'month') return fillMonths(sorted);
  if (!sorted.length) return [];
  const out: string[] = [];
  const step = g === 'day' ? 1 : 7;
  const end = Date.parse(sorted[sorted.length - 1] + 'T00:00:00Z');
  for (let t = Date.parse(sorted[0] + 'T00:00:00Z'); t <= end; t += step * 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * tool_3 compose: count pain point occurrences per period (day, week or month). A review counts once per
 * pain point, however many of its chunks fall in that pain point's clusters.
 */
export function countByPeriod(painPoints: PainPoint[], metadata: ReviewMetadata[], granularity?: Granularity): CountTable {
  const g = granularity ?? chooseGranularity(metadata.map((m) => m.date));
  const seen = new Set<string>();
  const counts: Record<string, Record<string, number>> = {};
  const totals: Record<string, number> = {};
  for (const pp of painPoints) totals[pp.name] = 0;
  for (const m of metadata) {
    if (m.cluster === undefined) continue;
    const period = periodOf(m.date, g);
    for (const pp of painPoints) {
      if (!pp.clusters.includes(m.cluster)) continue;
      const key = `${pp.name}|${m.reviewId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      counts[period] ??= {};
      counts[period][pp.name] = (counts[period][pp.name] ?? 0) + 1;
      totals[pp.name]++;
    }
  }
  const allPeriods = [...new Set(metadata.map((m) => periodOf(m.date, g)))].sort();
  const periods = fillPeriods(allPeriods, g);
  const columns = painPoints.map((p) => p.name);
  return {
    granularity: g,
    periods,
    columns,
    rows: periods.map((period) => ({ period, counts: Object.fromEntries(columns.map((c) => [c, counts[period]?.[c] ?? 0])) })),
    totals,
  };
}

function fillMonths(sorted: string[]): string[] {
  if (!sorted.length) return [];
  const out: string[] = [];
  let [y, m] = sorted[0].split('-').map(Number);
  const [ey, em] = sorted[sorted.length - 1].split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}
