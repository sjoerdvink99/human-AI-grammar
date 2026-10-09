import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PipelineEvent, Triplet } from '../shared/types.ts';
import { extractTableContext, listTables, loadTable, saveUpload } from './tables.ts';
import { generateCharts, regenerateFrom } from './pipeline.ts';
import {
  composeExamples,
  extractSubtaskAnswers,
  loadAnswerTemplates,
  loadWeights,
  pretrainedWeights,
  saveWeights,
  selectTrainingExamples,
  train,
  WEIGHTS_FILE,
} from './train.ts';
import { abstractTriplets, combine, composeDataset, DEFAULT_ABSTRACTION_PROMPT, hasCuratedDataset, loadDataset, loadNvbenchTriplets, saveDataset } from './curate.ts';
import { MODEL_1, MODEL_2 } from './llm.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.text({ type: 'text/csv', limit: '20mb' }));

const wrap = (fn: (req: express.Request, res: express.Response) => unknown) => async (req: express.Request, res: express.Response) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (!res.headersSent) res.status(400).json({ error: (e as Error).message });
  }
};

/** NDJSON streaming of pipeline events */
function stream(res: express.Response, run: (emit: (e: PipelineEvent) => void) => Promise<void>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  const emit = (e: PipelineEvent) => res.write(JSON.stringify(e) + '\n');
  run(emit)
    .catch((e) => emit({ type: 'error', message: (e as Error).message }))
    .finally(() => res.end());
}

// ---- tables + tool_2 extract table_context
app.get('/api/tables', (_req, res) => res.json(listTables()));
app.get('/api/tables/:name', wrap((req, res) => {
  const table = loadTable(String(req.params.name));
  res.json({ table, tableContext: extractTableContext(table) });
}));
app.post('/api/tables/:name', wrap((req, res) => {
  const table = saveUpload(String(req.params.name), String(req.body));
  res.json({ table, tableContext: extractTableContext(table) });
}));

// ---- Process 1: utterance -> candidate paths -> retained paths + specifications
app.post('/api/generate', wrap((req, res) => {
  const { tableName, utterance } = req.body as { tableName: string; utterance: string };
  if (!utterance?.trim()) throw new Error('utterance is empty');
  const ctx = extractTableContext(loadTable(tableName));
  stream(res, (emit) => generateCharts(ctx, utterance.trim(), loadWeights(), emit));
}));

// ---- Process 3: edited step -> regenerate remaining steps -> specification
app.post('/api/regenerate', wrap((req, res) => {
  const { tableName, utterance, stepAnswers, stepSelection } = req.body;
  const ctx = extractTableContext(loadTable(tableName));
  stream(res, (emit) => regenerateFrom(ctx, utterance, loadWeights(), stepAnswers, Number(stepSelection), emit));
}));

// ---- Process 5: curation
app.get('/api/curate/triplets', (_req, res) => res.json({ triplets: loadNvbenchTriplets(), defaultPrompt: DEFAULT_ABSTRACTION_PROMPT }));
app.post('/api/curate/abstract', wrap(async (req, res) => {
  const { sampled, prompt, perTriplet, avoid } = req.body as { sampled: Triplet[]; prompt: string; perTriplet?: number; avoid?: Triplet[] };
  if (!sampled?.length) throw new Error('select at least one triplet');
  res.json({ triplets: await abstractTriplets(sampled, prompt, Math.min(Math.max(perTriplet ?? 2, 1), 5), avoid ?? []) });
}));
app.post('/api/curate/combine', wrap((req, res) => res.json({ triplets: combine(req.body.a ?? [], req.body.b ?? []) })));
app.post('/api/curate/dataset', wrap((req, res) => {
  const dataset = composeDataset(req.body.sampled ?? [], req.body.verified ?? []);
  saveDataset(dataset);
  res.json({ dataset });
}));
app.get('/api/dataset', (_req, res) => res.json({ dataset: loadDataset(), curated: hasCuratedDataset() }));

// ---- Process 6: training
app.get('/api/train/info', (_req, res) => {
  const w = loadWeights();
  res.json({
    answerTemplates: loadAnswerTemplates(),
    weights: { version: w.version, baseModel: w.baseModel, trainedAt: w.trainedAt, examples: w.examples.length, vocabulary: Object.keys(w.idf).length },
    models: { model_1: MODEL_1.model, model_2: MODEL_2.model },
  });
});
app.post('/api/train', wrap((_req, res) => {
  const dataset = loadDataset();
  const tpl = loadAnswerTemplates();
  const subtaskAnswers = extractSubtaskAnswers(dataset, tpl);
  const supervised = composeExamples(dataset, subtaskAnswers);
  const trainingExamples = selectTrainingExamples(supervised);
  const weights = train(pretrainedWeights(), trainingExamples);
  saveWeights(weights);
  res.json({
    subtaskAnswers,
    supervisedCount: supervised.length,
    trainingExamples: trainingExamples.slice(0, 60),
    trainingCount: trainingExamples.length,
    weights: { version: weights.version, trainedAt: weights.trainedAt, examples: weights.examples.length, vocabulary: Object.keys(weights.idf).length, topIdf: Object.entries(weights.idf).sort((a, b) => b[1] - a[1]).slice(0, 20) },
  });
}));

// ---- production static files
const dist = join(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`System X server on http://localhost:${port}`);
  if (!existsSync(WEIGHTS_FILE)) console.log('No trained weights yet: model_1 runs zero-shot until you train in the Train tab.');
});
