// Process 1, automated steps from (prompt_1 + generation_settings_1 + diffusiondb_1) to browser_1 data.
import crypto from 'node:crypto';
import type { Exploration, GenerationSettings, ImageItem, PipelineEvent, SampledParameters } from '../shared/types.js';
import { dbMean, loadDb } from './db.js';
import { embedImages, embedTexts } from './embed.js';
import { generateImage } from './generate.js';
import { assignClusters, composeJoint, cosine, extractKeywords, layout, linkKeywords } from './analysis.js';

export const explorations = new Map<string, Exploration>();

// [tool select] → sampled_parameters_1*
export function sampleParameters(settings: GenerationSettings): SampledParameters[] {
  const { rows } = loadDb();
  const n = settings.numImages;
  // Stratified guidance scales across the user's range so the cfg distribution is informative.
  return Array.from({ length: n }, (_, i) => {
    const lo = settings.cfgMin + ((settings.cfgMax - settings.cfgMin) * i) / n;
    const hi = settings.cfgMin + ((settings.cfgMax - settings.cfgMin) * (i + 1)) / n;
    const cfg = Math.round((lo + Math.random() * (hi - lo)) * 2) / 2;
    const sampler = settings.sampler === 'auto'
      ? rows[Math.floor(Math.random() * rows.length)]?.sampler ?? 'k_euler_ancestral'
      : settings.sampler;
    return { cfg, steps: settings.steps, sampler, seed: Math.floor(Math.random() * 4294967295) };
  });
}

// [tool match] → retrieved_results_1*
export function retrieve(queryEmbedding: number[], k: number): ImageItem[] {
  const { rows, embeddings } = loadDb();
  const mean = dbMean();
  return rows
    .filter((r) => embeddings.image[r.id])
    .map((r) => ({ ...r, source: 'retrieved' as const, similarity: cosine(queryEmbedding, embeddings.image[r.id], mean) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
}

export async function runExploration(
  prompt: string,
  settings: GenerationSettings,
  emit: (e: PipelineEvent) => void,
): Promise<Exploration> {
  const roundId = crypto.randomUUID().slice(0, 8);

  emit({ type: 'stage', stage: 'Sampling parameters' });
  const sampledParameters = sampleParameters(settings);
  emit({ type: 'params', sampledParameters });

  // [model_1 generate]~ → generated_images_1* (streamed one by one), in parallel with query encoding.
  emit({ type: 'stage', stage: 'Generating images', detail: `${sampledParameters.length} images` });
  const genPromise = Promise.all(
    sampledParameters.map(async (p, index) => {
      try {
        const svg = await generateImage(prompt, p);
        const image: ImageItem = { id: `${roundId}-g${index}`, source: 'generated', prompt, svg, ...p };
        emit({ type: 'image', index, image });
        return image;
      } catch (e) {
        emit({ type: 'image_error', index, error: (e as Error).message });
        return null;
      }
    }),
  );

  // [model_2 translate] → query_embedding_1 (+ database_image_embeddings_1*, precomputed)
  const [queryEmbedding] = await embedTexts([prompt]);
  // [tool match] → retrieved_results_1*
  const retrieved = retrieve(queryEmbedding, settings.numRetrieved);

  const generated = (await genPromise).filter((x): x is ImageItem => !!x);
  if (!generated.length) throw new Error('all image generations failed');

  // [model_2 translate] → image_features_1* + retrieved_prompt_features_1*
  emit({ type: 'stage', stage: 'Encoding images' });
  const { embeddings } = loadDb();
  const genFeatures = await embedImages(generated.map((g) => g.svg));
  const imageFeatures: Record<string, number[]> = {};
  generated.forEach((g, i) => (imageFeatures[g.id] = genFeatures[i]));
  retrieved.forEach((r) => (imageFeatures[r.id] = embeddings.image[r.id]));
  const promptFeatures: Record<string, number[]> = {};
  generated.forEach((g) => (promptFeatures[g.id] = queryEmbedding));
  retrieved.forEach((r) => (promptFeatures[r.id] = embeddings.prompt[r.id] ?? embeddings.image[r.id]));

  emit({ type: 'stage', stage: 'Laying out and clustering' });
  const all = [...generated, ...retrieved];
  const ids = all.map((x) => x.id);
  const mean = dbMean();
  // [tool compose] → joint_embeddings_1*
  const joint = ids.map((id) => composeJoint(imageFeatures[id], promptFeatures[id], mean));
  // [tool translate] → image_layout_1
  const points = layout(ids, joint);
  // [tool assign] → image_clusters_1 (k-means on image_layout so clusters are contiguous regions of the map)
  const clusters0 = assignClusters(ids, points.map((p) => [p.x, p.y]), points, settings.numClusters);
  // [tool extract] → candidate_keywords_1* + keyword_importance_1*
  const candidates = extractKeywords(prompt, retrieved);
  // [tool match] → recommended_keywords_1* + keyword_cluster_links_1
  const { recommended, clusters } = linkKeywords(candidates, clusters0, retrieved);

  const exploration: Exploration = {
    roundId,
    prompt,
    settings,
    sampledParameters,
    generated,
    retrieved,
    imageFeatures,
    layout: points,
    clusters,
    keywords: recommended,
  };
  explorations.set(roundId, exploration);
  return exploration;
}
