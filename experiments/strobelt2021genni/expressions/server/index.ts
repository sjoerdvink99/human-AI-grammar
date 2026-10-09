import express from 'express';
import path from 'node:path';
import { expandRanges, sampleRows, vocabularyFor } from '../shared/graph.ts';
import { Candidate, ConstraintGraph, Dataset, FieldRanges, Row } from '../shared/types.ts';
import { parseCsv, syntheticDataset } from './dataset.ts';
import { model1Generate, model2Assign } from './model.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.text({ type: 'text/csv', limit: '5mb' }));

// dataset_1 lives on the server so tool steps can sample from it.
let dataset: Dataset = syntheticDataset();
const vocab = () => vocabularyFor(dataset.columns);

const wrap = (fn: (req: express.Request) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
};

/** Run async jobs with limited concurrency (each model call spawns a CLI process). */
async function pool<T, R>(items: T[], n: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const j = i++; out[j] = await f(items[j]); }
  }));
  return out;
}

const generateOne = async (input: Row, graph: ConstraintGraph | null): Promise<Candidate> => {
  try {
    const [c] = await model1Generate({ input, vocab: vocab(), k: 1, graph });
    return c ?? { segments: [], valid: false, problems: ['no output'] };
  } catch (e) {
    return { segments: [], valid: false, problems: [(e as Error).message] };
  }
};

app.get('/api/dataset', (_req, res) => res.json({ ...dataset, vocab: vocab() }));
app.post('/api/dataset', wrap(async (req) => {
  dataset = typeof req.body === 'string' ? parseCsv(req.body) : syntheticDataset();
  return { ...dataset, vocab: vocab() };
}));

// Processes 1 & 3: [model_1 generate]~ (optionally constrained by a graph and a beam_path prefix)
app.post('/api/generate', wrap(async (req) => {
  const { input, k = 4, graph = null, prefix = [] } = req.body as { input: Row; k?: number; graph?: ConstraintGraph | null; prefix?: string[] };
  return { candidates: await model1Generate({ input, vocab: vocab(), k: Math.min(Math.max(1, k), 6), graph, prefix }) };
}));

// Process 2: [model_2 assign]
app.post('/api/assign', wrap(async (req) => {
  const { input, text } = req.body as { input: Row; text: string };
  if (!text?.trim()) throw new Error('manual_text is empty');
  return { segments: await model2Assign(input, text, vocab()) };
}));

// Process 5: [tool select] then [model_1 generate]~ per forecast input
app.post('/api/forecast', wrap(async (req) => {
  const { graph, n = 6, seed = 1 } = req.body as { graph: ConstraintGraph; n?: number; seed?: number };
  const inputs = sampleRows(dataset.rows, Math.min(n, 12), seed);
  const results = await pool(inputs, 4, (r) => generateOne(r, graph));
  return { inputs, results };
}));

// Process 6: [tool execute] then [model_1 generate]~ per range input
app.post('/api/ranges', wrap(async (req) => {
  const { graph, ranges } = req.body as { graph: ConstraintGraph; ranges: FieldRanges };
  const { rows: inputs, total } = expandRanges(ranges, dataset.columns, 12);
  if (!inputs.length) throw new Error('specify at least one value for at least one field');
  const results = await pool(inputs, 4, (r) => generateOne(r, graph));
  return { inputs, total, results };
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(import.meta.dirname, '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
