// model_3 translate: language* -> numeric* (embeddings).
// The Claude CLI offers no embedding endpoint, so the default implementation is a local
// TF-IDF vectorizer over hashed unigrams+bigrams, L2-normalised. Replace embed() to use a
// learned embedding model; callers only depend on its signature.
const DIM = 1024;
const STOP = new Set(('a an the and or but of to in on for with at by from is are was were be been being it its this that ' +
  'these those as not no so if then than too very can could would should will just about into over under more most ' +
  'i me my we our you your they them their he she his her there here what which who whom when where why how all any ' +
  'some such only own same other do does did doing have has had having up down out off again further once').split(' '));

function tokens(text) {
  const words = String(text).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/(ing|ed|es|s)$/, ''));
  const out = [...words];
  for (let i = 0; i + 1 < words.length; i++) out.push(words[i] + '_' + words[i + 1]);
  return out;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % DIM;
}

/** @param {string[]} texts @returns {Promise<number[][]>} */
export async function embed(texts) {
  const toks = texts.map(tokens);
  const df = new Map();
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) || 0) + 1);
  const n = texts.length;
  return toks.map((t) => {
    const v = new Array(DIM).fill(0);
    for (const w of t) v[hash(w)] += Math.log(1 + n / (df.get(w) || 1));
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / norm);
  });
}

export function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
