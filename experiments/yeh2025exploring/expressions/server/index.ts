import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { embed, embedBackend } from './embed.ts';
import { Projector } from './project.ts';
import { kmeans } from './cluster.ts';
import { activations, conceptVectors, trainSAE, topActivating, type SAE } from './sae.ts';
import {
  generateFromPrompt, invert, labelClusters, labelConcepts, polishEach, polishVariants,
  promptIdeas, slerpSteps, steer,
} from './ops.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

// ---- application state (single in-memory session), named after design identifiers
const state = {
  dataset: [] as string[],
  embeddings: [] as number[][],
  positions: [] as [number, number][],
  projector: new Projector(),
  clusterIds: [] as number[],
  categoryLabels: [] as string[],
  referenceSentences: [] as string[],
  referenceEmbeddings: [] as number[][],
  sae: null as SAE | null,
  conceptVectors: [] as number[][],
  conceptLabels: [] as string[],
  conceptExamples: [] as string[][],
  conceptIds: [] as number[], // live (non-dead) SAE features, in display order
};

const app = express();
app.use(express.json({ limit: '20mb' }));

const route = (fn: (body: any) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  try {
    res.json(await fn(req.body ?? {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: (e as Error).message });
  }
};

const requireDataset = () => { if (!state.dataset.length) throw new Error('Load a dataset first.'); };
const sentenceAt = (index: number) => {
  requireDataset();
  const text = state.dataset[index];
  if (text === undefined) throw new Error('Unknown sentence index.');
  return { text, embedding: state.embeddings[index] };
};
const pool = () => ({
  texts: [...state.dataset, ...state.referenceSentences],
  vectors: [...state.embeddings, ...state.referenceEmbeddings],
});
// renders a vector through the learned concepts (if any) for the inversion prompt
const describe = (v: number[]) => {
  if (!state.sae) return [];
  const acts = activations(state.sae, v);
  return state.conceptIds.map((id) => ({ label: state.conceptLabels[id], activation: acts[id] }))
    .sort((a, b) => b.activation - a.activation);
};
const clampCount = (n: unknown, max = 20) => Math.max(1, Math.min(max, Math.round(Number(n) || 1)));

app.get('/api/sample', (_req, res) => {
  res.type('text/plain').send(fs.readFileSync(path.join(here, 'sample.txt'), 'utf8'));
});

app.get('/api/status', (_req, res) => res.json({ embedBackend, n: state.dataset.length }));

// ---- process 1: dataset -> [model_1 translate] embeddings -> [tool_1 translate] positions
app.post('/api/dataset', route(async ({ sentences }) => {
  const dataset = [...new Set((sentences as string[]).map((s) => String(s).trim()).filter(Boolean))].slice(0, 3000);
  if (dataset.length < 5) throw new Error('Provide at least 5 sentences.');
  state.dataset = dataset;
  state.embeddings = await embed(dataset);
  state.positions = state.projector.fit(state.embeddings);
  state.clusterIds = []; state.categoryLabels = [];
  return { dataset, positions: state.positions, embedBackend };
}));

// ---- process 2: [tool_3 assign] cluster ids -> [model_2 generate]~ category labels
app.post('/api/clusters', route(async ({ k }) => {
  requireDataset();
  const kk = Math.max(2, Math.min(20, Number(k) || 8));
  state.clusterIds = kmeans(state.embeddings, kk);
  const used = Math.max(...state.clusterIds) + 1;
  state.categoryLabels = await labelClusters(state.dataset, state.clusterIds, used);
  return { clusterIds: state.clusterIds, categoryLabels: state.categoryLabels };
}));

// ---- process 4: reference sentences -> [model_1 translate] -> [model_3 train] -> [tool_4 match] -> [model_4 generate]~
app.post('/api/concepts/train', route(async ({ sentences, useDataset, features, epochs }) => {
  const refs: string[] = useDataset ? state.dataset : (sentences as string[] ?? []).map((s) => String(s).trim()).filter(Boolean);
  if (refs.length < 20) throw new Error('Provide at least 20 reference sentences.');
  state.referenceSentences = refs;
  state.referenceEmbeddings = useDataset ? state.embeddings : await embed(refs);
  const k = Math.max(4, Math.min(128, Number(features) || 32));
  const sae = trainSAE(state.referenceEmbeddings, { features: k, epochs: Math.max(10, Math.min(500, Number(epochs) || 150)) });
  const stats = topActivating(sae, state.referenceEmbeddings, refs);
  // drop dead or near-universal features before labelling
  const live = stats.map((s, i) => ({ ...s, i })).filter((s) => s.examples.length >= 2 && s.freq < 0.6);
  if (!live.length) throw new Error('Concept training produced no usable features; try more reference sentences.');
  const labels = await labelConcepts(live.map((s) => s.examples));
  state.sae = sae;
  state.conceptVectors = conceptVectors(sae);
  state.conceptIds = live.map((s) => s.i);
  state.conceptLabels = []; state.conceptExamples = [];
  live.forEach((s, j) => { state.conceptLabels[s.i] = labels[j]; state.conceptExamples[s.i] = s.examples; });
  return {
    concepts: live.map((s, j) => ({ id: s.i, label: labels[j], examples: s.examples, freq: s.freq })),
  };
}));

// ---- process 5: [tool_4 match] suggested concepts for the selected sentence
app.post('/api/concepts/suggest', route(async ({ index }) => {
  const { embedding } = sentenceAt(index);
  if (!state.sae) throw new Error('Learn concepts first.');
  const acts = activations(state.sae, embedding);
  return {
    suggestedConcepts: state.conceptIds
      .map((id) => ({ id, label: state.conceptLabels[id], activation: acts[id] }))
      .sort((a, b) => b.activation - a.activation),
  };
}));

// ---- process 5: [tool_5 modify] -> [model_5 translate] -> [model_6 modify]~
app.post('/api/concepts/apply', route(async ({ index, settings, count }) => {
  const { embedding } = sentenceAt(index);
  if (!state.sae) throw new Error('Learn concepts first.');
  const conceptSettings = (settings as { id: number; strength: number }[])
    .filter((s) => state.conceptIds.includes(s.id) && Number(s.strength) !== 0)
    .map((s) => ({ id: s.id, strength: Math.max(-2, Math.min(2, Number(s.strength))) }));
  if (!conceptSettings.length) throw new Error('Choose at least one concept with a non-zero strength.');
  const editedEmbedding = steer(embedding, state.conceptVectors, conceptSettings);
  const [inverted] = await invert([editedEmbedding], pool(), describe);
  const conceptSentences = await polishVariants(inverted.text, clampCount(count));
  return { invertedConceptSentence: inverted, conceptSentences };
}));

// ---- process 6: [tool_4 match] endpoint suggestions near the clicked location
app.post('/api/interpolate/suggest', route(async ({ x, y }) => {
  requireDataset();
  const ranked = state.positions
    .map((p, i) => ({ i, d: (p[0] - x) ** 2 + (p[1] - y) ** 2 }))
    .sort((a, b) => a.d - b.d).slice(0, 5);
  return { endpointSuggestions: ranked.map((r) => ({ index: r.i, text: state.dataset[r.i] })) };
}));

// ---- process 6: [model_1 translate] -> [tool_5 interpolate] -> [model_5 translate] -> [model_6 modify]~
app.post('/api/interpolate/run', route(async ({ index, endpoint, count }) => {
  const { embedding } = sentenceAt(index);
  const endpointSentence = String(endpoint ?? '').trim();
  if (!endpointSentence) throw new Error('Choose or write an endpoint sentence.');
  const [endpointEmbedding] = await embed([endpointSentence]);
  const interpolated = slerpSteps(embedding, endpointEmbedding, clampCount(count, 12));
  const inverted = await invert(interpolated, pool(), describe);
  const interpolationSentences = await polishEach(inverted.map((i) => i.text));
  return { invertedInterpolationSentences: inverted, interpolationSentences };
}));

// ---- process 7
app.post('/api/llm/ideas', route(async ({ index }) => ({ promptIdeas: await promptIdeas(sentenceAt(index).text) })));
app.post('/api/llm/generate', route(async ({ index, prompt, count }) => {
  const p = String(prompt ?? '').trim();
  if (!p) throw new Error('Write a prompt first.');
  return { llmSentences: await generateFromPrompt(sentenceAt(index).text, p, clampCount(count)) };
}));

// ---- processes 8–10: outputs -> [model_1 translate] -> [tool_1 translate] positions on the existing map
app.post('/api/project', route(async ({ sentences }) => {
  requireDataset();
  const texts = (sentences as string[]).map(String);
  const vecs = await embed(texts);
  return { positions: state.projector.transform(vecs) };
}));

// production: serve the built frontend
const dist = path.join(here, '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => {
  console.log(`System X server on http://localhost:${PORT}`);
  embed(['warm up']).then(() => console.log(`[embed] backend: ${embedBackend}`));
});
