// [tool match] steps: seed_trope (P2, P3) and additive_trope (P2).
// Deterministic TF-IDF cosine similarity between the block context and each trope's text.
import type { AdditiveStrategy, MatchedTrope, Trope } from '../../shared/types.ts';
import { getTrope, HttpError } from './tropeDatabase.ts';

const STOP = new Set(
  'a an and are as at be but by for from has have he her his in into is it its of on or she that the their them they this to was were who with will when what which while not no one all can'.split(' '),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z'-]+/g) ?? [])
    .map((w) => w.replace(/'s$/, '').replace(/s$/, ''))
    .filter((w) => w.length > 2 && !STOP.has(w));
}

const tropeText = (t: Trope) => `${t.name} ${t.name} ${t.category} ${t.description} ${t.example}`;

type Vec = Map<string, number>;

function buildIdf(docs: string[][]): Map<string, number> {
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = new Map<string, number>();
  for (const [w, n] of df) idf.set(w, Math.log((1 + docs.length) / (1 + n)) + 1);
  return idf;
}

function vectorize(tokens: string[], idf: Map<string, number>): Vec {
  const v: Vec = new Map();
  for (const w of tokens) v.set(w, (v.get(w) ?? 0) + 1);
  for (const [w, tf] of v) v.set(w, tf * (idf.get(w) ?? Math.log(2) + 1));
  return v;
}

function cosine(a: Vec, b: Vec): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [, x] of a) na += x * x;
  for (const [w, y] of b) {
    nb += y * y;
    const x = a.get(w);
    if (x) dot += x * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Similarity of every trope to `text`, sorted descending. */
export function rankTropes(text: string, db: Trope[]): { trope: Trope; score: number }[] {
  const docs = db.map((t) => tokenize(tropeText(t)));
  const idf = buildIdf(docs);
  const q = vectorize(tokenize(text), idf);
  return db
    .map((t, i) => ({ trope: t, score: cosine(q, vectorize(docs[i], idf)) }))
    .sort((a, b) => b.score - a.score || a.trope.id.localeCompare(b.trope.id));
}

/** seed_trope: the pinned trope, or the database trope most similar to the context. */
export function matchSeedTrope(context: string, seedTropeId: string | null, db: Trope[]): MatchedTrope {
  if (seedTropeId) {
    const trope = getTrope(seedTropeId);
    const score = rankTropes(context, [trope])[0]?.score ?? 0;
    return { trope, score, reason: 'Chosen by you in the settings.' };
  }
  const ranked = rankTropes(context, db);
  const best = ranked[0];
  if (!best || best.score === 0) {
    // nothing overlaps: deterministic fallback so the pipeline can continue
    const idx = hashString(context) % db.length;
    return { trope: db[idx], score: 0, reason: 'No word overlap with the block; picked a trope deterministically from the block text.' };
  }
  return { trope: best.trope, score: best.score, reason: 'Most similar trope to the block text (TF-IDF cosine).' };
}

/** additive_trope: a second trope chosen from the database relative to the seed. */
export function matchAdditiveTrope(
  seed: Trope,
  context: string,
  strategy: AdditiveStrategy,
  additiveTropeId: string | null,
  db: Trope[],
  randomSeed: number = Date.now(),
): MatchedTrope {
  if (additiveTropeId) {
    if (additiveTropeId === seed.id) throw new HttpError(400, 'Additive trope must differ from the seed trope');
    return { trope: getTrope(additiveTropeId), score: 0, reason: 'Chosen by you in the settings.' };
  }
  const others = db.filter((t) => t.id !== seed.id);
  if (strategy === 'random') {
    const t = others[Math.abs(randomSeed) % others.length];
    return { trope: t, score: 0, reason: 'Random trope from the database.' };
  }
  const ranked = rankTropes(`${tropeText(seed)} ${context}`, others);
  if (strategy === 'similar') {
    // most similar trope from a different category, so the combination adds something new
    const pick = ranked.find((r) => r.trope.category !== seed.category) ?? ranked[0];
    return { trope: pick.trope, score: pick.score, reason: `Most similar trope outside the “${seed.category}” category.` };
  }
  // contrasting: among the least similar third, rotate with randomSeed so repeated rounds vary
  const tail = ranked.slice(Math.floor((ranked.length * 2) / 3));
  const pick = tail[Math.abs(randomSeed) % tail.length];
  return { trope: pick.trope, score: pick.score, reason: 'A trope with little overlap with the seed (contrasting).' };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}
