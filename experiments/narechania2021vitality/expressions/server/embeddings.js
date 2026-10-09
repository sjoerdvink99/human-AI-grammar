// model_1 translate (specter_embeddings, query_embedding) and model_2 translate (glove_embeddings).
// The Claude CLI cannot return dense neural embeddings, so each model role returns an interpretable
// vector over a fixed set of axes; the vectors are validated and L2-normalised here.
import { callModel } from './llm.js';

// model_1: document-level semantic facets (role of the SPECTER-style paper encoder).
export const SPECTER_AXES = [
  'graph and network visualization', 'text and document visualization', 'time-series and temporal data',
  'geospatial and map visualization', 'scientific and volume visualization', 'medical and biological data',
  'uncertainty representation', 'high-dimensional data and dimensionality reduction',
  'machine learning model interpretation', 'visualization recommendation and automation',
  'natural language interfaces', 'perception and cognition', 'color and visual encoding',
  'evaluation and user studies', 'design study with domain experts', 'survey or literature review',
  'interaction techniques', 'immersive, VR or AR', 'mobile and small displays', 'accessibility',
  'storytelling and communication', 'collaboration and provenance', 'visual analytics systems',
  'education and literacy', 'social media and public data', 'software and performance engineering',
  'theory and frameworks', 'human-AI collaboration', 'dashboards and business data',
  'trees and hierarchies', 'sports, games and entertainment', 'security and cyber data',
];

// model_2: word-level term salience (role of averaged GloVe word vectors).
export const GLOVE_TERMS = [
  'graph', 'network', 'node', 'edge', 'layout', 'text', 'document', 'topic', 'word', 'time', 'series',
  'temporal', 'map', 'spatial', 'geographic', 'volume', 'flow', 'medical', 'patient', 'gene', 'uncertainty',
  'probability', 'projection', 'cluster', 'dimension', 'model', 'neural', 'learning', 'explanation',
  'recommendation', 'language', 'query', 'perception', 'color', 'chart', 'study', 'participants',
  'experts', 'survey', 'interaction', 'virtual', 'mobile', 'accessible', 'story', 'collaboration',
  'provenance', 'dashboard', 'tree',
];

const BATCH = Number(process.env.EMBED_BATCH || 12);

function paperText(p) {
  return `${p.title}\n${(p.abstract || '').slice(0, 1200)}`;
}

function specterPrompt(papers) {
  return `You are a document encoder for scientific papers. For each paper, rate how strongly it is about each axis on a 0.0-1.0 scale (0 = not at all, 1 = central topic). Rate from the whole document meaning, not keyword overlap.

Axes (in order, ${SPECTER_AXES.length} total):
${SPECTER_AXES.map((a, i) => `${i}. ${a}`).join('\n')}

Papers:
${papers.map(p => `[${p.id}]\n${paperText(p)}`).join('\n\n')}

Answer with JSON only, listing for each paper the axis numbers with a non-zero rating (omitted axes count as 0):
{"vectors": {"<paper id>": {"<axis number>": <rating>, ...}, ...}}`;
}

function glovePrompt(papers) {
  return `You are a word-level encoder. For each paper, give the salience of each vocabulary term in its title and abstract on a 0.0-1.0 scale: 1 if the word (or an inflection or close synonym) is used prominently, around 0.5 if mentioned, 0 if absent. Judge words, not overall topic.

Vocabulary (in order, ${GLOVE_TERMS.length} terms):
${GLOVE_TERMS.map((t, i) => `${i}. ${t}`).join('\n')}

Papers:
${papers.map(p => `[${p.id}]\n${paperText(p)}`).join('\n\n')}

Answer with JSON only, listing for each paper the term numbers with non-zero salience (omitted terms count as 0):
{"vectors": {"<paper id>": {"<term number>": <salience>, ...}, ...}}`;
}

export function validateVector(v, dim) {
  if (v && !Array.isArray(v) && typeof v === 'object') {
    const dense = new Array(dim).fill(0);
    for (const [k, val] of Object.entries(v)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i >= dim) throw new Error(`index ${k} out of range`);
      dense[i] = val;
    }
    if (dense.every(x => !x)) throw new Error('empty vector');
    v = dense;
  }
  if (!Array.isArray(v) || v.length !== dim) throw new Error(`vector has length ${v?.length}, expected ${dim}`);
  const clean = v.map(x => {
    const n = Number(x);
    if (!Number.isFinite(n)) throw new Error('vector contains a non-number');
    return Math.min(1, Math.max(0, n));
  });
  return normalize(clean);
}

export function normalize(v) {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return norm > 0 ? v.map(x => +(x / norm).toFixed(5)) : v.map(() => 0);
}

async function embedBatch(papers, makePrompt, dim, attempt = 1) {
  try {
    const out = await callModel(makePrompt(papers));
    const vectors = out?.vectors || {};
    const result = {};
    for (const p of papers) result[p.id] = validateVector(vectors[p.id], dim);
    return result;
  } catch (e) {
    if (attempt < 3) return embedBatch(papers, makePrompt, dim, attempt + 1);
    throw e;
  }
}

async function embedAll(papers, makePrompt, dim, { cache = {}, onProgress, concurrency = 4 } = {}) {
  const todo = papers.filter(p => !cache[p.id]);
  const batches = [];
  for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  let done = 0;
  const worker = async () => {
    while (batches.length) {
      const b = batches.shift();
      Object.assign(cache, await embedBatch(b, makePrompt, dim));
      done += b.length;
      onProgress?.(done, todo.length, cache);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return papers.map(p => cache[p.id]);
}

/** model_1 translate: papers -> specter_embeddings (also used for query_embedding). */
export const specterEmbed = (papers, opts) => embedAll(papers, specterPrompt, SPECTER_AXES.length, opts);
/** model_2 translate: papers -> glove_embeddings. */
export const gloveEmbed = (papers, opts) => embedAll(papers, glovePrompt, GLOVE_TERMS.length, opts);
