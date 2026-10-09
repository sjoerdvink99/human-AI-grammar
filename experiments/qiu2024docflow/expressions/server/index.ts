import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { alignDocuments, embedAnswers, embedDocuments, embedQuestion, extractAnswers } from './operations.ts';

const app = express();
app.use(express.json({ limit: '50mb' }));

const PIPELINE_DIR = path.resolve('data/pipelines');
fs.mkdirSync(PIPELINE_DIR, { recursive: true });

type Handler = (body: any) => Promise<unknown>;
const route = (fn: Handler): express.RequestHandler => async (req, res) => {
  try {
    res.json(await fn(req.body));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
};

const strings = (x: unknown, name: string): string[] => {
  if (!Array.isArray(x) || x.some((s) => typeof s !== 'string')) throw new Error(`${name} must be string[]`);
  return x as string[];
};

// P1 model_1 translate
app.post('/api/embed', route(async (b) => ({
  vectors: await embedDocuments(strings(b.texts, 'texts'), strings(b.axes, 'axes'), b.batchSize),
})));
// P2/P6 model_1 translate (question)
app.post('/api/embed-question', route(async (b) => ({
  vector: await embedQuestion(String(b.question), strings(b.axes, 'axes')),
})));
// P2/P6 model_1 translate (aligned document embeddings)
app.post('/api/align', route(async (b) => ({
  vectors: await alignDocuments(strings(b.texts, 'texts'), String(b.question), strings(b.axes, 'axes'), b.batchSize),
})));
// P5/P6 model_2 extract
app.post('/api/answers', route(async (b) => ({
  answers: await extractAnswers(String(b.question), strings(b.texts, 'texts'), b.maxWords, b.batchSize),
})));
// P5/P6 model_2 translate
app.post('/api/answer-embeddings', route(async (b) =>
  embedAnswers(String(b.question), strings(b.answers, 'answers'), b.facets),
));

// P9 tool_1 translate: pipeline + save_request -> saved_pipeline
const safeName = (n: unknown) => String(n ?? '').replace(/[^\w\- ]/g, '').trim() || 'untitled';
app.post('/api/pipelines', route(async (b) => {
  const name = safeName(b.name);
  const record = { name, savedAt: new Date().toISOString(), pipeline: b.pipeline };
  fs.writeFileSync(path.join(PIPELINE_DIR, `${name}.json`), JSON.stringify(record, null, 2));
  return record;
}));
app.get('/api/pipelines', route(async () =>
  fs.readdirSync(PIPELINE_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')),
));
// P10 tool_1 translate: saved_pipeline + load_request -> pipeline
app.get('/api/pipelines/:name', (req, res) => {
  const file = path.join(PIPELINE_DIR, `${safeName(req.params.name)}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'not found' });
  res.json(JSON.parse(fs.readFileSync(file, 'utf8')));
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.resolve('dist')));
  app.use((_req, res) => res.sendFile(path.resolve('dist/index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
