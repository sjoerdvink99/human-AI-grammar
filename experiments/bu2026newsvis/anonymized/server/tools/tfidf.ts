// tool_1 match: deterministic lexical retrieval (TF-IDF cosine) of chunks for each focus question.
import type { Chunk, RelevantChunk } from "../../shared/types.js";

const STOP = new Set(
  "a an and are as at be by for from has have in is it its of on or that the this to was were will with what which who how why when where do does did can could should would about into than then there their they them these those our we you your not no but if so".split(" "),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map((t) => t.replace(/(ies|es|s)$/, (m) => (m === "ies" ? "y" : "")));
}

function vectorize(tokens: string[], idf: Map<string, number>): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  const v = new Map<string, number>();
  for (const [t, c] of tf) v.set(t, (c / tokens.length) * (idf.get(t) ?? 0));
  return v;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0, na = 0, nb = 0;
  for (const [, x] of a) na += x * x;
  for (const [, x] of b) nb += x * x;
  for (const [t, x] of a) dot += x * (b.get(t) ?? 0);
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function similarity(texts: string[], queries: string[]): number[][] {
  const docs = texts.map(tokenize);
  const idf = new Map<string, number>();
  const all = [...docs, ...queries.map(tokenize)];
  const df = new Map<string, number>();
  for (const d of all) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  for (const [t, n] of df) idf.set(t, Math.log(1 + all.length / n));
  const dv = docs.map((d) => vectorize(d, idf));
  return queries.map((q) => {
    const qv = vectorize(tokenize(q), idf);
    return dv.map((d) => cosine(qv, d));
  });
}

/** r3 + r2 → r4: the top chunks per focus question (deduplicated, best question kept). */
export function tool1MatchChunks(chunks: Chunk[], questions: string[], perQuestion = 4, minScore = 0.02): RelevantChunk[] {
  if (!questions.length) return chunks.map((c) => ({ chunkId: c.id, text: c.text, score: 1, question: "" }));
  const sims = similarity(chunks.map((c) => c.text), questions);
  const best = new Map<string, RelevantChunk>();
  sims.forEach((row, qi) => {
    row
      .map((score, ci) => ({ score, ci }))
      .filter((x) => x.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, perQuestion)
      .forEach(({ score, ci }) => {
        const c = chunks[ci];
        const prev = best.get(c.id);
        if (!prev || prev.score < score) best.set(c.id, { chunkId: c.id, text: c.text, score: +score.toFixed(3), question: questions[qi] });
      });
  });
  // Keep document order.
  const order = new Map(chunks.map((c, i) => [c.id, i]));
  return [...best.values()].sort((a, b) => order.get(a.chunkId)! - order.get(b.chunkId)!);
}
