import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import { state, type Sentence } from './state.js';
import { embed, embeddingBackend, EMBED_MODEL } from './embed.js';
import { clusterDataset, nameClusters } from './categorize.js';
import { prepareConcepts, suggestConcepts } from './concepts.js';
import { invertEmbedding } from './invert.js';
import { steer, interpolate, nearbyEndpoints, fixAndVary, fixGrammar, promptIdeas, llmGenerate } from './augment.js';

const app = express();
app.use(express.json({ limit: '20mb' }));

const MAX_COUNT = 10;

// ---------------- Process 1 + 2 + 4 trigger ----------------
async function loadDataset(name: string, rows: { text: string; category?: string | null }[]) {
  const version = ++state.version;
  const clean = rows.map((r) => ({ text: String(r.text ?? '').trim(), category: r.category ? String(r.category).trim() : null })).filter((r) => r.text);
  const unique = clean.filter((r, i) => clean.findIndex((s) => s.text === r.text) === i);
  if (unique.length < 3) throw new Error('A dataset needs at least 3 sentences');
  state.datasetName = name;
  state.dataset = unique.map((r, i): Sentence => ({ id: i, text: r.text, category: r.category, clusterId: null }));
  state.hasCategories = state.dataset.some((s) => s.category);
  state.categoryLabels = [];
  state.generatedEmbeddings.clear();
  Object.assign(state.conceptStatus, { phase: 'idle', progress: 0, info: '' });
  state.sae = null; state.concepts = []; state.conceptVectors = [];
  // model_1 translate → embeddings_1
  state.embeddings = await embed(state.dataset.map((s) => s.text));
  // tool_1 translate → positions_1
  state.positions = state.projection.fit(state.embeddings);

  // Process 2: only when the uploaded dataset lacks categories
  if (!state.hasCategories) {
    state.categorizing = true;
    (async () => {
      try {
        const ids = clusterDataset(state.embeddings); // tool_3 assign
        if (state.version !== version) return;
        state.dataset.forEach((s, i) => (s.clusterId = ids[i]));
        const labels = await nameClusters(state.dataset.map((s) => s.text), ids); // model_2 generate~
        if (state.version !== version) return;
        state.categoryLabels = labels;
        state.dataset.forEach((s) => (s.category = labels[s.clusterId!]));
      } catch (e) {
        console.error('[categorize]', e);
        if (state.version === version) state.dataset.forEach((s) => (s.category = s.clusterId != null ? `Cluster ${s.clusterId + 1}` : null));
      } finally {
        if (state.version === version) state.categorizing = false;
      }
    })();
  } else {
    state.categorizing = false;
  }
  // Process 4 runs in the background so concept augmentation is ready when needed
  void prepareConcepts();
}

function publicState() {
  return {
    name: state.datasetName,
    hasCategories: state.hasCategories,
    categorizing: state.categorizing,
    embeddingBackend,
    embeddingModel: EMBED_MODEL,
    sentences: state.dataset.map((s, i) => ({ ...s, x: state.positions[i]?.[0] ?? 0, y: state.positions[i]?.[1] ?? 0 })),
    conceptStatus: state.conceptStatus,
  };
}

function sentenceById(id: number) {
  const i = state.dataset.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`Unknown sentence ${id}`);
  return { sentence: state.dataset[i], embedding: state.embeddings[i] };
}

const wrap = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) => {
    fn(req, res).then((data) => res.json(data)).catch((e) => {
      console.error(e);
      res.status(e instanceof z.ZodError ? 400 : 500).json({ error: e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : String(e.message ?? e) });
    });
  };

app.get('/api/state', wrap(async () => publicState()));
app.get('/api/status', wrap(async () => ({ categorizing: state.categorizing, conceptStatus: state.conceptStatus, version: state.version })));

app.post('/api/dataset', wrap(async (req) => {
  const body = z.object({ name: z.string(), rows: z.array(z.object({ text: z.string(), category: z.string().nullish() })).min(3).max(5000) }).parse(req.body);
  await loadDataset(body.name, body.rows);
  return publicState();
}));

app.post('/api/dataset/sample', wrap(async () => {
  const text = readFileSync(new URL('./data/sample.txt', import.meta.url), 'utf8');
  await loadDataset('Food delivery feedback (sample)', text.split('\n').map((t) => ({ text: t })));
  return publicState();
}));

// ---------------- Process 4 / 5 ----------------
app.get('/api/concepts', wrap(async () => ({
  status: state.conceptStatus,
  concepts: state.concepts.map((c) => ({ id: c.id, label: c.label, examples: c.examples.slice(0, 5), frequency: c.frequency })),
})));

app.post('/api/concepts/suggest', wrap(async (req) => {
  const { sentenceId } = z.object({ sentenceId: z.number() }).parse(req.body);
  return { suggested: suggestConcepts(sentenceById(sentenceId).embedding) };
}));

app.post('/api/augment/concepts', wrap(async (req) => {
  const body = z.object({
    sentenceId: z.number(),
    settings: z.array(z.object({ id: z.number(), weight: z.number().min(-3).max(3).refine((w) => w !== 0, 'weight must be non-zero') })).min(1).max(8),
    count: z.number().int().min(1).max(MAX_COUNT),
  }).parse(req.body);
  if (state.conceptStatus.phase !== 'ready') throw new Error('Concepts are still being prepared');
  const { embedding } = sentenceById(body.sentenceId);
  const edited = steer(embedding, body.settings);              // tool_5 modify
  const inverted = await invertEmbedding(edited);              // model_5 translate
  const sentences = await fixAndVary(inverted.text, body.count); // model_6 modify~
  return { inverted, sentences };
}));

// ---------------- Process 6 ----------------
app.post('/api/interpolation/endpoints', wrap(async (req) => {
  const b = z.object({ sentenceId: z.number(), x: z.number(), y: z.number() }).parse(req.body);
  return { suggestions: nearbyEndpoints({ x: b.x, y: b.y }, b.sentenceId) };
}));

app.post('/api/augment/interpolate', wrap(async (req) => {
  const b = z.object({ sentenceId: z.number(), endpoint: z.string().trim().min(2), count: z.number().int().min(1).max(MAX_COUNT) }).parse(req.body);
  const { embedding } = sentenceById(b.sentenceId);
  const [endpointEmbedding] = await embed([b.endpoint]);                        // model_1 translate
  const vectors = interpolate(embedding, endpointEmbedding, b.count);          // tool_5 interpolate
  const inverted = await Promise.all(vectors.map((v) => invertEmbedding(v)));  // model_5 translate
  const sentences = await fixGrammar(inverted.map((i) => i.text));             // model_6 modify~
  return { inverted, sentences: sentences.map((text, i) => ({ text, t: (i + 1) / (b.count + 1) })) };
}));

// ---------------- Process 7 ----------------
app.post('/api/llm/ideas', wrap(async (req) => {
  const { sentenceId } = z.object({ sentenceId: z.number() }).parse(req.body);
  return { ideas: await promptIdeas(sentenceById(sentenceId).sentence.text) };
}));

app.post('/api/augment/llm', wrap(async (req) => {
  const b = z.object({ sentenceId: z.number(), prompt: z.string().trim().min(3).max(500), count: z.number().int().min(1).max(MAX_COUNT) }).parse(req.body);
  return { sentences: await llmGenerate(sentenceById(b.sentenceId).sentence.text, b.prompt, b.count) };
}));

// ---------------- Processes 8–10: embed + project generated sentences ----------------
app.post('/api/project', wrap(async (req) => {
  const { items } = z.object({ items: z.array(z.object({ id: z.string(), text: z.string().min(1) })).max(200) }).parse(req.body);
  const embs = await embed(items.map((i) => i.text));            // model_1 translate
  const pos = state.projection.transform(embs);                   // tool_1 translate
  items.forEach((it, i) => state.generatedEmbeddings.set(it.id, embs[i]));
  return { positions: items.map((it, i) => ({ id: it.id, x: pos[i][0], y: pos[i][1] })) };
}));

// production: serve the built frontend
if (process.env.NODE_ENV === 'production' && existsSync('dist')) {
  app.use(express.static('dist'));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
