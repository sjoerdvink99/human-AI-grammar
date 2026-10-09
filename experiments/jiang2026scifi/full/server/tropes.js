// trope_database_1 and the two [tool match] steps (semantic retrieval).
// Retrieval is a local TF-IDF cosine similarity: deterministic, no external service.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

export function loadTropeDatabase(file = path.join(here, '..', 'data', 'tropes.json')) {
  const rows = JSON.parse(readFileSync(file, 'utf8'));
  for (const r of rows) {
    if (!r.id || !r.name || !r.description) throw new Error(`Invalid trope row ${JSON.stringify(r)}`);
  }
  return rows;
}

const STOP = new Set(('a an the and or of to in on for with by is are be as at from that this its it their they them who whose which while into than then so can may often whole one all any each such been has have had but not no nor out over under up down there these those our we you he she his her was were will would could should only also more most other some very same what when where why how between through across about after before because during own new').split(' '));

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map(stem);
}

function stem(w) {
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function tropeText(t) {
  // Name and category are weighted by repetition.
  return `${t.name} ${t.name} ${t.category} ${t.description}`;
}

export class TropeIndex {
  constructor(rows) {
    this.rows = rows;
    const docs = rows.map((r) => tokenize(tropeText(r)));
    const df = new Map();
    for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) || 0) + 1);
    this.idf = new Map([...df].map(([w, n]) => [w, Math.log((1 + rows.length) / (1 + n)) + 1]));
    this.vectors = docs.map((d) => this.vectorize(d));
  }

  vectorize(tokens) {
    const tf = new Map();
    for (const w of tokens) tf.set(w, (tf.get(w) || 0) + 1);
    const v = new Map();
    let norm = 0;
    for (const [w, n] of tf) {
      const x = n * (this.idf.get(w) || 0);
      if (x > 0) { v.set(w, x); norm += x * x; }
    }
    norm = Math.sqrt(norm) || 1;
    for (const [w, x] of v) v.set(w, x / norm);
    return v;
  }

  static cosine(a, b) {
    let s = 0;
    const [small, big] = a.size < b.size ? [a, b] : [b, a];
    for (const [w, x] of small) { const y = big.get(w); if (y) s += x * y; }
    return s;
  }

  rankText(text) {
    const q = this.vectorize(tokenize(text));
    return this.rows
      .map((row, i) => ({ row, score: TropeIndex.cosine(q, this.vectors[i]) }))
      .sort((a, b) => b.score - a.score);
  }
}

/** Text of a worldbuilding block used for matching. */
export function blockQueryText(block) {
  return [block.title, block.text, ...(block.tags || [])].filter(Boolean).join(' ');
}

/**
 * [tool match] target_block → seed_trope: the trope closest to the block.
 * Returns seed plus the runner-up list so the writer can change the seed idea.
 */
export function matchSeedTrope(index, block) {
  const ranked = index.rankText(blockQueryText(block));
  const [best] = ranked;
  return {
    seedTrope: { ...best.row, similarity: round(best.score) },
    alternatives: ranked.slice(1, 8).map((r) => ({ ...r.row, similarity: round(r.score) })),
  };
}

/**
 * [tool match] seed_trope + trope_database → additive_trope: a *moderately* similar trope.
 * Tropes are ranked by similarity to the seed; the band skips the nearest ~15%
 * (too close to be novel) and stops at ~50% (too far to combine coherently).
 * Element categories from the settings, when given, are preferred within the band.
 */
export function matchAdditiveTropes(index, seedTrope, settings = {}) {
  const i = index.rows.findIndex((r) => r.id === seedTrope.id);
  if (i < 0) throw new Error(`Seed trope ${seedTrope.id} not in database`);
  const sv = index.vectors[i];
  const ranked = index.rows
    .map((row, j) => ({ row, score: j === i ? -1 : TropeIndex.cosine(sv, index.vectors[j]) }))
    .filter((r) => r.row.id !== seedTrope.id)
    .sort((a, b) => b.score - a.score);
  const n = ranked.length;
  const lo = Math.max(1, Math.floor(n * 0.15));
  const hi = Math.max(lo + 3, Math.ceil(n * 0.5));
  let band = ranked.slice(lo, hi);
  const cats = (settings.categories || []).map((c) => c.toLowerCase());
  if (cats.length) {
    const pref = band.filter((r) => cats.includes(r.row.category.toLowerCase()));
    const rest = band.filter((r) => !cats.includes(r.row.category.toLowerCase()));
    band = [...pref, ...rest];
  }
  const candidates = band.map((r) => ({ ...r.row, similarity: round(r.score) }));
  return { additiveTrope: candidates[0], candidates };
}

function round(x) { return Math.round(x * 1000) / 1000; }
