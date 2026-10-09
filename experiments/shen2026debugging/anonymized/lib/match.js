// tool_1 match: deterministic TF-IDF cosine retrieval of library patterns for each aspect.
import { PATTERNS } from './patterns.js';

const STOP = new Set('a an the and or of to for with in on at by is are be as it its this that from into per each one two use used'.split(' '));
const tokenize = (s) => s.toLowerCase().match(/[a-z0-9]+/g)?.filter((t) => t.length > 1 && !STOP.has(t)).map(stem) ?? [];
const stem = (t) => t.replace(/(ings|ing|ies|es|s)$/, '');

const docs = PATTERNS.map((p) => tokenize(p.name + ' ' + p.text));
const df = new Map();
docs.forEach((d) => new Set(d).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
const idf = (t) => Math.log((PATTERNS.length + 1) / ((df.get(t) || 0) + 1)) + 1;

function vec(tokens) {
  const v = new Map();
  tokens.forEach((t) => v.set(t, (v.get(t) || 0) + 1));
  for (const [t, c] of v) v.set(t, c * idf(t));
  return v;
}
function cos(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (const [t, x] of a) { na += x * x; if (b.has(t)) dot += x * b.get(t); }
  for (const x of b.values()) nb += x * x;
  return dot / (Math.sqrt(na * nb) || 1);
}
const docVecs = docs.map(vec);

/** aspects: string[] (r5*) -> matched patterns (r6*) as language items, deduplicated */
export function matchPatterns(aspects, perAspect = 2) {
  const picked = new Map();
  for (const aspect of aspects) {
    const q = vec(tokenize(aspect));
    docVecs
      .map((d, i) => ({ i, score: cos(q, d) }))
      .filter((x) => x.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, perAspect)
      .forEach(({ i, score }) => {
        const prev = picked.get(i);
        if (!prev || prev.score < score) picked.set(i, { ...PATTERNS[i], score: +score.toFixed(3), aspect });
      });
  }
  return [...picked.values()].sort((a, b) => b.score - a.score);
}
