import express, { type Response } from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import type { StepAnswers, SubtaskId, SupervisedExample, TableContext, Triplet } from '../shared/types.ts';
import { SUBTASK_IDS } from '../shared/types.ts';
import { generateCandidates, regenerateFrom, type ProgressEvent } from './generate.ts';
import { abstractUtterances, combineAbstract, composeDataset, DEFAULT_ABSTRACTION_PROMPT, loadDataset } from './dataset.ts';
import { NVBENCH_TRIPLETS, TABLES } from './tables.ts';
import {
  answerTemplates,
  composeSupervisedExamples,
  extractSubtaskAnswers,
  getTrainedWeights,
  pretrainedWeights,
  selectTrainingExamples,
  setTrainedWeights,
  summarizeWeights,
  train,
  type SubtaskAnswers,
} from './training.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));

function sse(res: Response) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  return (event: object) => res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function isContext(x: any): x is TableContext {
  return x && typeof x === 'object' && Array.isArray(x.columns) && typeof x.tableName === 'string';
}

app.get('/api/tables', (_req, res) => res.json(TABLES));

app.get('/api/weights', (_req, res) => res.json(summarizeWeights(getTrainedWeights())));

// Process 1 — generate candidate charts (streams candidate_paths_1..6, then retained_paths_1 + specifications_1)
app.post('/api/generate', async (req, res) => {
  const { tableContext, utterance, k = 3, beamWidth = 4, alternatives = 3 } = req.body ?? {};
  if (!isContext(tableContext) || typeof utterance !== 'string' || !utterance.trim()) {
    return res.status(400).json({ error: 'tableContext and a non-empty utterance are required' });
  }
  const send = sse(res);
  try {
    const retained = await generateCandidates(tableContext, utterance.trim(), getTrainedWeights(), { k, beamWidth, alternatives }, (e: ProgressEvent) => send(e));
    send({ type: 'done', retained });
  } catch (e: any) {
    send({ type: 'error', message: e?.message ?? String(e) });
  }
  res.end();
});

// Process 3 — edit an intermediate answer and regenerate the following steps
app.post('/api/regenerate', async (req, res) => {
  const { tableContext, utterance, answers, editedStep } = req.body ?? {};
  if (!isContext(tableContext) || typeof utterance !== 'string' || !answers || !SUBTASK_IDS.includes(editedStep)) {
    return res.status(400).json({ error: 'tableContext, utterance, answers and editedStep are required' });
  }
  const send = sse(res);
  try {
    const result = await regenerateFrom(tableContext, utterance, answers as StepAnswers, editedStep as SubtaskId, getTrainedWeights(), (e) => send(e));
    send({ type: 'done', ...result });
  } catch (e: any) {
    send({ type: 'error', message: e?.message ?? String(e) });
  }
  res.end();
});

// Process 5 — construct abstract utterance dataset
app.get('/api/nvbench', (_req, res) => res.json({ triplets: NVBENCH_TRIPLETS, defaultPrompt: DEFAULT_ABSTRACTION_PROMPT }));

app.post('/api/dataset/abstract', async (req, res) => {
  const { triplets, prompt, round } = req.body ?? {};
  if (!Array.isArray(triplets) || !triplets.length || typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'sampled triplets and an abstraction prompt are required' });
  }
  try {
    res.json({ triplets: await abstractUtterances(triplets as Triplet[], prompt, Number(round) || 1) });
  } catch (e: any) {
    res.status(500).json({ error: e?.message ?? String(e) });
  }
});

app.post('/api/dataset/combine', (req, res) => {
  const { first, additional } = req.body ?? {};
  res.json({ combined: combineAbstract(first ?? [], additional ?? []) });
});

app.post('/api/dataset/compose', (req, res) => {
  const { verified, sampled } = req.body ?? {};
  res.json({ dataset: composeDataset(verified ?? [], sampled ?? []) });
});

app.get('/api/dataset', (_req, res) => res.json({ dataset: loadDataset() }));

// Process 6 — prepare stepwise supervision and fine-tune
app.get('/api/training/templates', (_req, res) => res.json({ templates: answerTemplates(), pretrained: summarizeWeights(pretrainedWeights()) }));

app.post('/api/training/extract', (_req, res) => {
  const dataset = loadDataset();
  if (!dataset) return res.status(400).json({ error: 'No dataset yet — construct one in the dataset builder first' });
  res.json({ subtaskAnswers: extractSubtaskAnswers(dataset) });
});

app.post('/api/training/compose', (req, res) => {
  res.json({ examples: composeSupervisedExamples((req.body?.subtaskAnswers ?? []) as SubtaskAnswers[]) });
});

app.post('/api/training/select', (req, res) => {
  res.json(selectTrainingExamples((req.body?.examples ?? []) as SupervisedExample[]));
});

app.post('/api/training/train', (req, res) => {
  const { training, heldOut } = req.body ?? {};
  if (!Array.isArray(training) || !training.length) return res.status(400).json({ error: 'no training examples' });
  const w = setTrainedWeights(train(pretrainedWeights(), training as SupervisedExample[], Number(heldOut) || 0));
  res.json(summarizeWeights(w));
});

const dist = path.resolve(import.meta.dirname, '..', 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  getTrainedWeights();
  console.log(`System X server on http://localhost:${port}`);
});
