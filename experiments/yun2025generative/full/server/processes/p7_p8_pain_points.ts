// Process 7 — Automatic Pain Point Tracking
// (dated_reviews_1)* -> [tool_3 decompose] -> (review_chunks_1)* + (review_metadata_1)*
//   -> [model_2 translate] -> + (review_vectors_1)*
//   -> [tool_3 assign] -> + (cluster_labels_1)*
//   -> [tool_1 match] -> (representative_chunks_1)* + (cluster_labels_1)* + (review_metadata_1)*
//   -> [model_1 generate]~ -> (pain_points_1)* + ...
//   -> [tool_3 compose] -> (pain_point_counts_1)
//   -> [tool_4 translate] -> (pain_point_sheet_1) + (pain_point_chart_1)   (browser: Sheet + chart)
//
// Process 8 — Guided Pain Point Tracking: same pipeline after [human specify] of
// target_categories, with [model_1 compose] focusing the analysis on those categories.
import { callModel, asObject, asString, asArray } from '../model.ts';
import { embed } from '../embed.ts';
import { chooseK, chunkReviews, countByPeriod, kmeans } from '../processing.ts';
import { representativesByCluster } from '../vectorSearch.ts';
import { newId, now, save } from '../store.ts';
import type { PainPoint, PainPointWidget, ReviewMetadata, Space } from '../types.ts';

const REPS_PER_CLUSTER = 6;

export function startPainPoints(space: Space, reviewSetId: string, targetCategories: string[] = []): PainPointWidget {
  const rs = space.reviewSets.find((r) => r.id === reviewSetId);
  if (!rs || rs.status !== 'done') throw Object.assign(new Error('Choose an imported review set.'), { status: 400 });
  const cats = [...new Set(targetCategories.map((c) => c.trim()).filter(Boolean))];
  const mode = cats.length ? 'guided' : 'auto';
  if (cats.length > 8) throw Object.assign(new Error('At most 8 categories.'), { status: 400 });
  const n = space.widgets.filter((w) => w.kind === 'painpoints').length + 1;
  const w: PainPointWidget = {
    id: newId('wp_'), kind: 'painpoints', mode, createdAt: now(), reviewSetId, targetCategories: cats, status: 'running', painPoints: [],
    title: mode === 'auto' ? `Pain points ${n} · ${rs.appName}` : `Tracker ${n} · ${rs.appName}: ${cats.join(', ')}`.slice(0, 90),
  };
  space.widgets.push(w);
  save();
  void runPainPoints(space, w);
  return w;
}

async function runPainPoints(space: Space, w: PainPointWidget) {
  const step = (m: string) => { w.progress = m; save(); };
  try {
    const rs = space.reviewSets.find((r) => r.id === w.reviewSetId)!;
    // tool_3 decompose
    step('Splitting reviews into chunks');
    const { chunks, metadata } = chunkReviews(rs.reviews);
    if (chunks.length < 4) throw new Error('Not enough review text to analyse.');
    w.chunkCount = chunks.length;
    // model_2 translate
    step(`Embedding ${chunks.length} chunks`);
    const vectors = await embed(chunks);
    // tool_3 assign (k-means)
    step('Clustering');
    const k = chooseK(chunks.length);
    const { labels, centroids } = kmeans(vectors, k);
    labels.forEach((l, i) => (metadata[i].cluster = l));
    w.clusterCount = k;
    // tool_1 match: representative chunks per cluster
    const reps = representativesByCluster(vectors, labels, centroids, REPS_PER_CLUSTER);
    const clusters = Object.entries(reps).map(([c, idx]) => {
      const members = metadata.filter((m) => m.cluster === Number(c));
      const avg = members.reduce((s, m) => s + m.rating, 0) / (members.length || 1);
      return { id: Number(c), size: members.length, avgRating: avg, examples: idx.map((i) => chunks[i]) };
    }).filter((c) => c.size > 0);

    step('Identifying pain points');
    const painPoints = w.mode === 'auto'
      ? await identifyPainPoints(rs.appName ?? 'the app', clusters)          // model_1 generate
      : await focusPainPoints(rs.appName ?? 'the app', clusters, w.targetCategories); // model_1 compose
    w.painPoints = painPoints;

    // tool_3 compose: counts over time. Guided trackers count per specified category.
    step('Counting occurrences');
    const columns: PainPoint[] = w.mode === 'auto'
      ? painPoints
      : w.targetCategories.map((cat) => ({
          name: cat, description: '', examples: [],
          clusters: [...new Set(painPoints.filter((p) => p.category === cat).flatMap((p) => p.clusters))],
        }));
    w.counts = countByPeriod(columns, metadata as ReviewMetadata[]);
    w.status = 'done';
    w.progress = undefined;
  } catch (e) {
    w.status = 'error';
    w.error = (e as Error).message;
  }
  save();
}

interface ClusterInfo { id: number; size: number; avgRating: number; examples: string[] }

function clusterText(clusters: ClusterInfo[]) {
  return clusters
    .map((c) => `Cluster ${c.id} (${c.size} chunks, avg rating ${c.avgRating.toFixed(1)}★):\n${c.examples.map((e) => `  - ${e}`).join('\n')}`)
    .join('\n\n');
}

function parsePainPoints(v: unknown, clusters: ClusterInfo[], categories?: string[]): PainPoint[] {
  const ids = new Set(clusters.map((c) => c.id));
  const used = new Set<number>();
  const out: PainPoint[] = [];
  for (const raw of asArray(asObject(v).painPoints, 'painPoints')) {
    const o = asObject(raw);
    const name = asString(o.name, 'name');
    const category = categories ? String(o.category ?? '') : undefined;
    if (categories && !categories.includes(category!)) continue;
    // each cluster belongs to at most one pain point
    const cl = (Array.isArray(o.clusters) ? o.clusters : []).map(Number).filter((c) => ids.has(c) && !used.has(c));
    if (!cl.length) continue;
    cl.forEach((c) => used.add(c));
    out.push({
      name, category, clusters: cl,
      description: typeof o.description === 'string' ? o.description : '',
      examples: clusters.filter((c) => cl.includes(c.id)).flatMap((c) => c.examples).slice(0, 4),
    });
  }
  if (!out.length) throw new Error('model returned no valid pain points');
  // pain point names must be unique columns
  const seen = new Map<string, number>();
  for (const p of out) { const n = seen.get(p.name) ?? 0; seen.set(p.name, n + 1); if (n) p.name = `${p.name} (${n + 1})`; }
  return out;
}

/** model_1 generate (process 7): clusters → overarching pain points. */
async function identifyPainPoints(app: string, clusters: ClusterInfo[]): Promise<PainPoint[]> {
  return callModel(
    {
      op: 'p7.generate',
      system: 'You are a product analyst who turns clustered app-store review excerpts into a concise set of user pain points.',
      prompt: `App: ${app}\n\nReview excerpts were clustered by meaning. Representative excerpts per cluster:\n\n${clusterText(clusters)}\n\nIdentify the overarching user pain points (problems, frustrations, missing features). Name each pain point in 2-5 words, describe it in one sentence, and list the cluster ids it covers. Merge clusters that describe the same problem. Leave out clusters that are praise or not about a problem. Each cluster id may appear in at most one pain point.`,
      schema: {
        type: 'object',
        properties: {
          painPoints: {
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, description: { type: 'string' }, clusters: { type: 'array', items: { type: 'integer' } } },
              required: ['name', 'description', 'clusters'],
            },
          },
        },
        required: ['painPoints'],
      },
    },
    (v) => parsePainPoints(v, clusters),
  );
}

/** model_1 compose (process 8): clusters + target_categories → focused pain points. */
async function focusPainPoints(app: string, clusters: ClusterInfo[], categories: string[]): Promise<PainPoint[]> {
  return callModel(
    {
      op: 'p8.compose',
      system: 'You are a product analyst. You analyse clustered app-store review excerpts only with respect to the pain point categories the user specified.',
      prompt: `App: ${app}\n\nCategories of interest:\n${categories.map((c) => `- ${c}`).join('\n')}\n\nReview excerpts were clustered by meaning. Representative excerpts per cluster:\n\n${clusterText(clusters)}\n\nFor each category, identify the specific issues (problems, complaints, unmet needs — not praise) users report that fall within it. For each issue give a short name (2-5 words), a one-sentence description, the category it belongs to (exactly as written above), and the cluster ids that express it. Ignore clusters that do not fit any category. Each cluster id may appear in at most one issue.`,
      schema: {
        type: 'object',
        properties: {
          painPoints: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                category: { type: 'string', enum: categories },
                name: { type: 'string' },
                description: { type: 'string' },
                clusters: { type: 'array', items: { type: 'integer' } },
              },
              required: ['category', 'name', 'description', 'clusters'],
            },
          },
        },
        required: ['painPoints'],
      },
    },
    (v) => parsePainPoints(v, clusters, categories),
  );
}
