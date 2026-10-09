// Model operations of the design. One prompt per operation, built only from the representations in the
// preceding state. Results are cached on disk per batch so re-running a node is cheap.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callModel, type ModelRole } from './model.ts';

const CACHE_DIR = path.resolve('data/cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

async function cached<T>(key: unknown, fn: () => Promise<T>): Promise<T> {
  const hash = crypto.createHash('sha256').update(JSON.stringify(key)).digest('hex');
  const file = path.join(CACHE_DIR, `${hash}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const value = await fn();
  fs.writeFileSync(file, JSON.stringify(value));
  return value;
}

const MAX_DOC_CHARS = 1500;
const clip = (s: string, n = MAX_DOC_CHARS) => (s.length > n ? s.slice(0, n) + '…' : s);

function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

function numberedTexts(texts: string[]) {
  return texts.map((t, i) => `[${i + 1}] ${clip(t).replace(/\s+/g, ' ')}`).join('\n');
}

function vectorValidator(n: number, dims: number) {
  return (v: unknown): number[][] => {
    const vectors = (v as { vectors?: unknown }).vectors;
    if (!Array.isArray(vectors) || vectors.length !== n) throw new Error(`expected ${n} vectors`);
    return vectors.map((vec) => {
      if (!Array.isArray(vec) || vec.length !== dims) throw new Error(`expected ${dims} dimensions`);
      return vec.map((x) => Math.max(0, Math.min(9, Number(x) || 0)));
    });
  };
}

// ---------- model_1 translate: text -> embedding over concept axes ----------

function axisList(axes: string[]) {
  return axes.map((a, i) => `${i + 1}. ${a}`).join('\n');
}

async function embedBatch(role: ModelRole, texts: string[], axes: string[], question?: string) {
  const task = question
    ? `For each document, score ONLY the parts of its content that bear on the question below; ` +
      `content unrelated to the question counts as 0. A document irrelevant to the question gets all zeros.\n` +
      `Question: "${question}"`
    : `For each text, score how strongly it is about each axis.`;
  const prompt =
    `${task}\n\nAxes (scores are integers 0-9, 0 = not at all, 9 = central):\n${axisList(axes)}\n\n` +
    `Texts:\n${numberedTexts(texts)}\n\n` +
    `Return JSON {"vectors": [[...${axes.length} integers...], ...]} with exactly ${texts.length} vectors in text order.`;
  return cached({ op: question ? 'align' : 'embed', role, texts, axes, question }, () =>
    callModel(role, prompt, vectorValidator(texts.length, axes.length)),
  );
}

function normalize(v: number[]) {
  const n = Math.hypot(...v);
  return n === 0 ? v.map(() => 0) : v.map((x) => x / n);
}

/** P1 / model_1 translate: corpus + embedding_settings -> document_embeddings */
export async function embedDocuments(texts: string[], axes: string[], batchSize = 15) {
  const batches = await Promise.all(chunk(texts, batchSize).map((b) => embedBatch('model_1', b, axes)));
  return batches.flat().map(normalize);
}

/** P2 / model_1 translate: question -> question_embedding */
export async function embedQuestion(question: string, axes: string[]) {
  const [v] = await embedBatch('model_1', [question], axes);
  return normalize(v);
}

/** P2 / model_1 translate: document texts + question -> aligned_document_embeddings */
export async function alignDocuments(texts: string[], question: string, axes: string[], batchSize = 15) {
  const batches = await Promise.all(
    chunk(texts, batchSize).map((b) => embedBatch('model_1', b, axes, question)),
  );
  // Not normalised: the magnitude says how much of the document bears on the question (0 = irrelevant).
  return batches.flat().map((v) => v.map((x) => x / 9));
}

// ---------- model_2 extract: documents + question -> answers ----------

export async function extractAnswers(question: string, texts: string[], maxWords = 6, batchSize = 12) {
  const run = (batch: string[]) => {
    const prompt =
      `Answer the question below separately for each document, using only that document.\n` +
      `Question: "${question}"\n\n` +
      `Rules: each answer is at most ${maxWords} words, a short noun phrase that can be grouped with ` +
      `answers from other documents. Use consistent wording for similar answers. ` +
      `If the document does not answer the question, answer "not mentioned".\n\n` +
      `Documents:\n${numberedTexts(batch)}\n\n` +
      `Return JSON {"answers": [string, ...]} with exactly ${batch.length} answers in document order.`;
    return cached({ op: 'answers', question, batch, maxWords }, () =>
      callModel('model_2', prompt, (v) => {
        const a = (v as { answers?: unknown }).answers;
        if (!Array.isArray(a) || a.length !== batch.length) throw new Error(`expected ${batch.length} answers`);
        // Enforce the word limit where the representation is produced, not only in the prompt.
        return a.map((s) => String(s).trim().split(/\s+/).slice(0, maxWords).join(' ') || 'not mentioned');
      }),
    );
  };
  return (await Promise.all(chunk(texts, batchSize).map(run))).flat();
}

// ---------- model_2 translate: answers -> answer_embeddings ----------

export async function embedAnswers(question: string, answers: string[], facets = 12) {
  const unique = [...new Set(answers)];
  const prompt =
    `These are short answers that different documents gave to the question "${question}".\n` +
    `Choose ${facets} facets (distinct semantic dimensions along which these answers differ), ` +
    `then score every answer on every facet with an integer 0-9. Answers that mean the same thing ` +
    `must get the same scores.\n\nAnswers:\n${numberedTexts(unique)}\n\n` +
    `Return JSON {"facets": [${facets} short strings], "vectors": [[${facets} integers], ...]} ` +
    `with exactly ${unique.length} vectors in answer order.`;
  const result = await cached({ op: 'answer-embed', question, unique, facets }, () =>
    callModel('model_2', prompt, (v) => {
      const f = (v as { facets?: unknown }).facets;
      if (!Array.isArray(f) || f.length !== facets) throw new Error(`expected ${facets} facets`);
      return { facets: f.map(String), vectors: vectorValidator(unique.length, facets)(v) };
    }),
  );
  const byAnswer = new Map(unique.map((a, i) => [a, normalize(result.vectors[i])]));
  return { facets: result.facets, vectors: answers.map((a) => byAnswer.get(a)!) };
}
