// Deterministic tools: tool_2 match (P3), tool_3 match (P6), and span validation for P1 extract.

/** Find a quote inside text; tolerant to whitespace differences. Returns {start,end} or null. */
export function locateQuote(text, quote) {
  if (!quote || !quote.trim()) return null;
  const q = quote.trim();
  const i = text.indexOf(q);
  if (i >= 0) return { start: i, end: i + q.length };
  // whitespace-insensitive match
  const escaped = q.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const m = new RegExp(escaped).exec(text);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** P3 [tool_2 match] : r10 passage vector + r11 document vectors* -> r12 similarities* */
export function cosineMatch(passageVector, documentVectors, documents) {
  return documents
    .map((d, i) => ({ docId: d.id, title: d.title, score: cosine(passageVector, documentVectors[i]) }))
    .sort((a, b) => b.score - a.score);
}

const STOP = new Set('the a an and or of to in on for with is are was were be been this that it as by at from we our their they not but which can has have'.split(' '));
export function tokens(s) {
  return String(s).toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];
}

/**
 * P6 [tool_3 match] : r17 strengths* + r18 weaknesses* + r19 recommendation + r16 bank* -> r20 exemplars*
 * Bank items with the same recommendation come first; ties broken by TF-IDF overlap with the selections.
 */
export function retrieveExemplars(bank, { strengths, weaknesses, recommendation }, k = 3) {
  const docs = bank.map((b) => tokens(b.text));
  const df = new Map();
  docs.forEach((ts) => new Set(ts).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const query = tokens([...strengths, ...weaknesses].join(' '));
  const N = bank.length || 1;
  const scored = bank.map((b, i) => {
    const set = new Set(docs[i]);
    let lexical = 0;
    for (const t of new Set(query)) if (set.has(t)) lexical += Math.log(1 + N / (df.get(t) || 1));
    const match = b.recommendation === recommendation ? 1 : 0;
    return { ...b, match, lexical };
  });
  scored.sort((a, b) => b.match - a.match || b.lexical - a.lexical);
  return scored.slice(0, k);
}
