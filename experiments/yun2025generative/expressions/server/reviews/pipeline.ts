// Processes 7 and 8: from dated_reviews to pain point counts, sheet and chart.
import type { Analysis, CountTable, PainPoint, Review, ReviewChunk, ReviewMeta } from '../../shared/types.ts';
import { newId, readJson, writeJson } from '../lib/db.ts';
import { cosine, kmeans } from '../lib/vector.ts';
import { callModel, embed } from '../model/provider.ts';
import { getDataset } from './fetch.ts';

const FILE = 'analyses.json';
export const listAnalyses = (datasetId?: string) => readJson<Analysis[]>(FILE, []).filter((a) => !datasetId || a.datasetId === datasetId);
export const getAnalysis = (id: string) => listAnalyses().find((a) => a.id === id);
function saveAnalysis(a: Analysis) {
  writeJson(FILE, [a, ...listAnalyses()]);
}

const MAX_CHUNKS = Number(process.env.MAX_REVIEW_CHUNKS ?? 2000);

/** tool_3 decompose: reviews -> sentence-level review_chunks + review_metadata */
export function decomposeReviews(reviews: Review[]): { chunks: ReviewChunk[]; meta: ReviewMeta[] } {
  const chunks: ReviewChunk[] = [];
  const meta: ReviewMeta[] = [];
  for (const r of reviews) {
    const sentences = r.text
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
      .map((s) => s.trim())
      .filter(Boolean);
    const pieces: string[] = [];
    let buf = r.title && !/^[.!?]*$/.test(r.title) ? r.title.replace(/[.!?]*$/, '.') : '';
    for (const s of sentences) {
      buf = buf ? `${buf} ${s}` : s;
      if (buf.split(' ').length >= 5) (pieces.push(buf), (buf = ''));
    }
    if (buf) pieces.length ? (pieces[pieces.length - 1] += ' ' + buf) : pieces.push(buf);
    pieces.forEach((text, i) => {
      const id = `${r.id}#${i}`;
      chunks.push({ id, text: text.slice(0, 600) });
      meta.push({ chunkId: id, reviewId: r.id, date: r.date, month: r.date.slice(0, 7), rating: r.rating });
    });
  }
  return { chunks: chunks.slice(0, MAX_CHUNKS), meta: meta.slice(0, MAX_CHUNKS) };
}

/** tool_1 match: chunks nearest to a centre vector, restricted to members. */
function representatives(centre: number[], members: number[], vectors: number[][], chunks: ReviewChunk[], k = 6): ReviewChunk[] {
  return members
    .map((i) => ({ i, s: cosine(vectors[i], centre) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map(({ i }) => chunks[i]);
}

/** tool_3 compose: pain point × month table of distinct reviews */
export function countByMonth(painPoints: PainPoint[], labels: number[], meta: ReviewMeta[]): CountTable {
  const months = [...new Set(meta.map((m) => m.month))].sort();
  const rows = painPoints.map((p) => {
    const reviewIds = new Map<string, ReviewMeta>();
    labels.forEach((l, i) => l === p.cluster && reviewIds.set(meta[i].reviewId, meta[i]));
    const ms = [...reviewIds.values()];
    const rated = ms.filter((m) => m.rating !== null);
    return {
      label: p.label,
      cluster: p.cluster,
      total: ms.length,
      avgRating: rated.length ? Math.round((rated.reduce((s, m) => s + (m.rating ?? 0), 0) / rated.length) * 10) / 10 : null,
      byMonth: months.map((mo) => ms.filter((m) => m.month === mo).length),
    };
  });
  rows.sort((a, b) => b.total - a.total);
  return { months, rows, totalReviews: new Set(meta.map((m) => m.reviewId)).size };
}

/** tool_4 translate: counts -> spreadsheet (CSV). The chart is rendered from the same table in the UI. */
export function toCsv(a: Analysis): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['pain_point', ...(a.kind === 'focused' ? ['category'] : []), 'description', 'reviews_total', 'avg_rating', ...a.counts.months];
  const lines = [header.map(esc).join(',')];
  for (const r of a.counts.rows) {
    const p = a.painPoints.find((x) => x.cluster === r.cluster);
    lines.push(
      [r.label, ...(a.kind === 'focused' ? [p?.category ?? ''] : []), p?.description ?? '', r.total, r.avgRating, ...r.byMonth].map(esc).join(','),
    );
  }
  return lines.join('\n');
}

export const PAIN_POINTS_PROMPT = `You analyse app store reviews. You get clusters of review excerpts (the excerpts closest to each cluster's centre) and the cluster sizes. For every cluster, write:
- "label": a short pain point name (2-6 words) that states the user problem specifically (e.g. "Crashes when uploading photos"). If the cluster is mainly praise rather than a problem, start the label with "Praise:".
- "description": one sentence describing the problem as users experience it.
Return exactly one item per cluster, using the cluster number given.`;

export const FOCUSED_PROMPT = `You analyse app store reviews for specific categories chosen by a product team. For each category you get the review excerpts most strongly assigned to it. For every category, write:
- "label": the specific, most common pain point within that category (2-8 words), grounded in the excerpts.
- "description": one or two sentences that summarise what users complain about in this category, mentioning recurring specifics.
If the excerpts show no real problem for a category, say so in the description and label it "No clear pain point".
Return exactly one item per category, using the category number given.`;

const ITEMS_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { n: { type: 'integer' }, label: { type: 'string' }, description: { type: 'string' } },
        required: ['n', 'label', 'description'],
      },
    },
  },
  required: ['items'],
};

function validateItems(v: unknown, count: number) {
  const items = (v as { items?: { n: number; label: string; description: string }[] }).items;
  if (!Array.isArray(items)) throw new Error('Invalid model output');
  const byN = new Map<number, { label: string; description: string }>();
  for (const it of items) if (Number.isInteger(it.n) && it.n >= 0 && it.n < count && String(it.label).trim()) byN.set(it.n, { label: String(it.label).trim(), description: String(it.description ?? '').trim() });
  if (byN.size < Math.ceil(count / 2)) throw new Error('Model returned too few items');
  return byN;
}

/** Process 7: discover pain points. */
export async function discoverPainPoints(input: { datasetId: string; k?: number }, log: (m: string) => void): Promise<Analysis> {
  const ds = getDataset(input.datasetId);
  if (!ds) throw new Error('Dataset not found');

  log('Splitting reviews into chunks (tool_3 decompose)…');
  const { chunks, meta } = decomposeReviews(ds.reviews);
  log(`${chunks.length} chunks from ${ds.reviews.length} reviews`);

  log('Embedding chunks (model_2 translate)…');
  const vectors = await embed(chunks.map((c) => c.text), log);

  const k = Math.max(2, Math.min(input.k ?? 8, 20, chunks.length));
  log(`Clustering into ${k} groups (tool_3 assign)…`);
  const { labels, centroids } = kmeans(vectors, k);

  log('Selecting representative chunks (tool_1 match)…');
  const reps = centroids.map((c, j) => representatives(c, labels.map((l, i) => (l === j ? i : -1)).filter((i) => i >= 0), vectors, chunks));
  const sizes = centroids.map((_, j) => labels.filter((l) => l === j).length);

  log('Naming pain points (model_1 generate)…');
  const prompt = reps
    .map((r, j) => `### Cluster ${j} (${sizes[j]} excerpts)\n${r.map((c) => `- ${c.text}`).join('\n')}`)
    .join('\n\n');
  const byN = await callModel({ role: 'model_1', system: PAIN_POINTS_PROMPT, prompt, schema: ITEMS_SCHEMA }, (v) => validateItems(v, k));

  const painPoints: PainPoint[] = centroids
    .map((_, j) => ({
      cluster: j,
      label: byN.get(j)?.label ?? `Cluster ${j + 1}`,
      description: byN.get(j)?.description ?? '',
      representativeQuotes: reps[j].map((c) => c.text),
      chunkCount: sizes[j],
    }))
    .filter((p) => p.chunkCount > 0);

  log('Counting reviews per pain point per month (tool_3 compose)…');
  const counts = countByMonth(painPoints, labels, meta);
  const a: Analysis = { id: newId(), kind: 'discover', datasetId: ds.id, createdAt: new Date().toISOString(), params: { k }, painPoints, counts };
  saveAnalysis(a);
  return a;
}

/** Minimum similarity for a chunk to be assigned to a target category; below it the chunk goes to "Other". */
export const CATEGORY_THRESHOLD = Number(process.env.CATEGORY_THRESHOLD ?? 0.2);

/** Process 8: focused pain points for human-specified target categories. */
export async function focusedPainPoints(input: { datasetId: string; targetCategories: string[] }, log: (m: string) => void): Promise<Analysis> {
  const ds = getDataset(input.datasetId);
  if (!ds) throw new Error('Dataset not found');
  const cats = [...new Set(input.targetCategories.map((c) => c.trim()).filter(Boolean))].slice(0, 12);
  if (!cats.length) throw new Error('Specify at least one target category');

  log('Splitting reviews into chunks (tool_3 decompose)…');
  const { chunks, meta } = decomposeReviews(ds.reviews);

  log('Embedding chunks and categories (model_2 translate)…');
  const all = await embed([...cats, ...chunks.map((c) => c.text)], log);
  const catVecs = all.slice(0, cats.length);
  const vectors = all.slice(cats.length);

  log('Assigning chunks to categories (tool_3 assign)…');
  const labels = vectors.map((v) => {
    let best = -1;
    let bs = CATEGORY_THRESHOLD;
    catVecs.forEach((c, j) => {
      const s = cosine(v, c);
      if (s > bs) (bs = s), (best = j);
    });
    return best;
  });

  log('Selecting representative chunks (tool_1 match)…');
  const reps = catVecs.map((c, j) => representatives(c, labels.map((l, i) => (l === j ? i : -1)).filter((i) => i >= 0), vectors, chunks));
  const sizes = cats.map((_, j) => labels.filter((l) => l === j).length);

  log('Composing focused pain points (model_1 compose)…');
  const prompt = cats
    .map((c, j) => `### Category ${j}: ${c} (${sizes[j]} excerpts assigned)\n${reps[j].map((x) => `- ${x.text}`).join('\n') || '(no excerpts assigned)'}`)
    .join('\n\n');
  const byN = await callModel({ role: 'model_1', system: FOCUSED_PROMPT, prompt, schema: ITEMS_SCHEMA }, (v) => validateItems(v, cats.length));

  const painPoints: PainPoint[] = cats.map((c, j) => ({
    cluster: j,
    category: c,
    label: byN.get(j)?.label ?? c,
    description: byN.get(j)?.description ?? '',
    representativeQuotes: reps[j].map((x) => x.text),
    chunkCount: sizes[j],
  }));
  log(`${labels.filter((l) => l === -1).length} chunks matched no category (Other)`);

  log('Counting reviews per category per month (tool_3 compose)…');
  const counts = countByMonth(painPoints, labels, meta);
  counts.rows.forEach((r) => (r.label = `${cats[r.cluster]} — ${r.label}`));
  const a: Analysis = {
    id: newId(),
    kind: 'focused',
    datasetId: ds.id,
    createdAt: new Date().toISOString(),
    params: { targetCategories: cats },
    painPoints,
    counts,
  };
  saveAnalysis(a);
  return a;
}
