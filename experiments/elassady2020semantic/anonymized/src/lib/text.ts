import type { Concept, ConceptFeatures, ConceptQuality, Doc, Highlight, Phrase } from './types';

const STOP = new Set(
  `a about above after again against all am an and any are as at be because been before being below between both but by
can could did do does doing down during each few for from further had has have having he her here hers herself him himself
his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours
ourselves out over own same she should so some such than that the their theirs them themselves then there these they this
those through to too under until up very was we were what when where which while who whom why will with would you your
yours yourself yourselves also get got one really much even still well like just would could thing things lot bit way
im ive dont doesnt didnt isnt wasnt cant wont its thats theres after every two three first last day days week weeks
month months year years time ever back make made use used using go going went`.split(/\s+/),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
}

/** [tool_1 extract] r1 → r3: candidate key phrases (unigrams + bigrams) ranked by summed TF-IDF. */
export function extractPhrases(docs: Doc[], limit = 80): Phrase[] {
  const df = new Map<string, number>();
  const tfidfSum = new Map<string, number>();
  const perDoc: Map<string, number>[] = docs.map((d) => {
    const toks = tokenize(d.text);
    const tf = new Map<string, number>();
    for (let i = 0; i < toks.length; i++) {
      const a = toks[i];
      if (!STOP.has(a) && !/^\d+$/.test(a)) tf.set(a, (tf.get(a) ?? 0) + 1);
      const b = toks[i + 1];
      if (b && !STOP.has(a) && !STOP.has(b)) {
        const bg = `${a} ${b}`;
        tf.set(bg, (tf.get(bg) ?? 0) + 1);
      }
    }
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return tf;
  });
  const n = docs.length;
  perDoc.forEach((tf) => {
    for (const [t, c] of tf) {
      const idf = Math.log((1 + n) / (1 + (df.get(t) ?? 0))) + 1;
      tfidfSum.set(t, (tfidfSum.get(t) ?? 0) + c * idf);
    }
  });
  return [...tfidfSum.entries()]
    .filter(([t]) => (df.get(t) ?? 0) >= 2)
    .map(([phrase, score]) => ({ phrase, docFreq: df.get(phrase) ?? 0, score: +score.toFixed(2) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Regex matching a keyword with simple inflections on its last word. */
export function keywordRegex(keyword: string): RegExp {
  const words = keyword.toLowerCase().trim().split(/\s+/).map(escapeRe);
  return new RegExp(`\\b${words.join('[\\s-]+')}(?:s|es|ed|ing|y|er)?\\b`, 'gi');
}

/** [tool_2 expand] r4 → r5_1: each concept expands into a per-document score via its keywords. */
export function expandConcepts(docs: Doc[], concepts: Concept[]): ConceptFeatures {
  const regs = concepts.map((c) => c.keywords.map(keywordRegex));
  const scores = docs.map((d) =>
    regs.map((rs) => {
      let hits = 0;
      for (const r of rs) hits += (d.text.match(r) ?? []).length;
      return +(1 - Math.exp(-hits)).toFixed(3);
    }),
  );
  return { conceptIds: concepts.map((c) => c.id), weights: concepts.map(() => 1), scores };
}

/** Weighted feature matrix derived from r5 (weights applied, disabled concepts dropped). */
export function weightedMatrix(f: ConceptFeatures): { X: number[][]; cols: number[] } {
  const cols = f.weights.map((w, i) => (w > 0 ? i : -1)).filter((i) => i >= 0);
  return { X: f.scores.map((row) => cols.map((j) => row[j] * f.weights[j])), cols };
}

/** [tool_1 evaluate] r5_2 → r6: coverage and distinctiveness of each concept. */
export function evaluateConcepts(f: ConceptFeatures): ConceptQuality[] {
  const n = f.scores.length;
  const col = (j: number) => f.scores.map((r) => r[j]);
  const cols = f.conceptIds.map((_, j) => col(j));
  const norm = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return f.conceptIds.map((id, j) => {
    const coverage = n ? cols[j].filter((x) => x > 0).length / n : 0;
    const others = cols.map((_, k) => k).filter((k) => k !== j && f.weights[k] > 0);
    let sim = 0;
    for (const k of others) {
      const d = norm(cols[j]) * norm(cols[k]);
      sim += d ? cols[j].reduce((s, x, i) => s + x * cols[k][i], 0) / d : 0;
    }
    const distinctiveness = others.length ? 1 - sim / others.length : 1;
    return { conceptId: id, coverage: +coverage.toFixed(3), distinctiveness: +distinctiveness.toFixed(3) };
  });
}

/** [tool_4 extract] r15 → r16: passages of the selected document that match concept keywords. */
export function highlightConcepts(text: string, concepts: Concept[]): Highlight[] {
  const out: Highlight[] = [];
  for (const c of concepts) {
    for (const k of c.keywords) {
      const r = keywordRegex(k);
      let m: RegExpExecArray | null;
      while ((m = r.exec(text))) out.push({ start: m.index, end: m.index + m[0].length, conceptId: c.id, keyword: k });
    }
  }
  out.sort((a, b) => a.start - b.start || b.end - a.end);
  // drop overlaps, keep the earliest / longest
  const res: Highlight[] = [];
  let lastEnd = -1;
  for (const h of out) if (h.start >= lastEnd) (res.push(h), (lastEnd = h.end));
  return res;
}
