// Deterministic tools from the design (no model calls here).
import { createHash } from 'node:crypto';

export const hashText = (t) => createHash('sha1').update(t).digest('hex').slice(0, 16);

// ---------- Process 1 support: verify that extracted evidence is verbatim ----------
// [model_1 extract] is not generative: every evidence span must be a real selection in the essay.
// Returns spans with character offsets; quotes that cannot be found are dropped.
export function locateSpans(essayText, rawSpans) {
  const spans = [];
  for (const s of rawSpans) {
    const quote = String(s.quote || '').trim();
    if (quote.length < 3) continue;
    const pos = findQuote(essayText, quote);
    if (!pos) continue;
    spans.push({ ...s, quote: essayText.slice(pos.start, pos.end), start: pos.start, end: pos.end });
  }
  spans.sort((a, b) => a.start - b.start);
  return spans;
}

function findQuote(text, quote) {
  let i = text.indexOf(quote);
  if (i >= 0) return { start: i, end: i + quote.length };
  // Whitespace/quote-mark tolerant match.
  const norm = (c) => (/\s/.test(c) ? ' ' : c.replace(/[‘’]/g, "'").replace(/[“”]/g, '"'));
  const map = [];
  let flat = '';
  for (let k = 0; k < text.length; k++) {
    const c = norm(text[k]);
    if (c === ' ' && flat.endsWith(' ')) continue;
    flat += c.toLowerCase();
    map.push(k);
  }
  const q = [...quote].map(norm).join('').replace(/ +/g, ' ').toLowerCase();
  i = flat.indexOf(q);
  if (i < 0) return null;
  return { start: map[i], end: map[i + q.length - 1] + 1 };
}

// ---------- Process 3: [tool_2 match] ----------
export function cosineSimilarity(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function matchToBaseline(baselineEmbedding, essayEmbeddings) {
  return essayEmbeddings.map(({ essayId, vector }) => ({
    essayId,
    similarity: Math.min(1, Math.max(-1, cosineSimilarity(baselineEmbedding, vector))),
  }));
}

// ---------- Process 6: [tool_3 match] retrieval over learning materials (BM25) ----------
const STOP = new Set('a an the and or but of to in on for with is are was were be been it its this that these those as at by from your you their they we our i he she his her not no can will would should could do does did has have had which who what when where how than then so if into about more most also such there here'.split(' '));

export const tokenize = (t) =>
  String(t).toLowerCase().match(/[a-z0-9']+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];

export function splitPassages(materials) {
  const passages = [];
  for (const m of materials) {
    const paras = m.text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 40);
    paras.forEach((text, i) => passages.push({ id: `${m.id}#${i}`, materialId: m.id, title: m.title, text }));
  }
  return passages;
}

export function retrievePassages(query, materials, k = 4) {
  const passages = splitPassages(materials);
  if (!passages.length) return [];
  const docs = passages.map((p) => tokenize(p.title + ' ' + p.text));
  const avgdl = docs.reduce((s, d) => s + d.length, 0) / docs.length;
  const df = new Map();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) || 0) + 1);
  const q = [...new Set(tokenize(query))];
  const k1 = 1.4, b = 0.75, N = docs.length;
  const scored = passages.map((p, i) => {
    const tf = new Map();
    for (const w of docs[i]) tf.set(w, (tf.get(w) || 0) + 1);
    let score = 0;
    for (const w of q) {
      const f = tf.get(w);
      if (!f) continue;
      const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * docs[i].length) / avgdl)));
    }
    return { ...p, score };
  });
  return scored.filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
}

export const FEEDBACK_REQUESTS = {
  strength: 'Praise a strength',
  weakness: 'Point out a weakness',
  suggestion: 'Suggest a concrete revision',
  question: 'Ask a reflective question',
};
