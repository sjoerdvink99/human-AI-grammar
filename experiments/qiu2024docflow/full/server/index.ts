import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CategorizeRequest, EmbeddingSettings, ProjectRequest, RetrieveRequest } from '../shared/types.js';
import { EMBEDDING_NETWORKS } from '../shared/types.js';
import { categorize } from './categorize.js';
import { getCorpus, listCorpora, parseCorpus, saveCorpus } from './corpus.js';
import { encodeDocuments, getEmbeddingSet } from './embeddings.js';
import { getJob, startJob } from './jobs.js';
import { loadPipeline, listPipelines, savePipeline } from './pipelines.js';
import { project } from './project.js';
import { retrieve } from './retrieval.js';

const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.text({ type: 'text/csv', limit: '200mb' }));

const wrap = (fn: (req: express.Request) => unknown) => async (req: express.Request, res: express.Response) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

// corpus_1 upload (CSV body) and sample
app.post('/api/corpus', wrap((req) => {
  const c = parseCorpus(String(req.body ?? ''), String(req.query.name ?? 'corpus.csv'));
  saveCorpus(c);
  return c;
}));
app.post('/api/corpus/sample', wrap(() => {
  const c = parseCorpus(readFileSync(path.resolve('data/sample_corpus.csv'), 'utf8'), 'sample_corpus.csv (synthetic)');
  saveCorpus(c);
  return c;
}));
app.get('/api/corpus', wrap(() => listCorpora()));
app.get('/api/corpus/:id', wrap((req) => getCorpus(String(req.params.id))));

// process 1: model_1 document encoding
app.post('/api/encode', wrap((req) => {
  const { corpusId, settings } = req.body as { corpusId: string; settings: EmbeddingSettings };
  if (!EMBEDDING_NETWORKS.includes(settings?.network)) throw new Error('unknown embedding network');
  getCorpus(corpusId);
  return { jobId: startJob(async (p) => {
    const set = await encodeDocuments(corpusId, settings, p);
    return { embeddingId: set.id, count: set.vectors.size };
  }) };
}));

// process 2 / 6: question-based retrieval
app.post('/api/retrieve', wrap((req) => {
  const body = req.body as RetrieveRequest;
  const q = String(body.question ?? '').trim();
  if (!q.endsWith('?')) throw new Error('a question must end with "?" (text without "?" is a lexical search)');
  getEmbeddingSet(body.embeddingId);
  return { jobId: startJob((p) => retrieve(body.embeddingId, body.docIds, q, p)) };
}));

// process 5 / 6: categorization
app.post('/api/categorize', wrap((req) => {
  const body = req.body as CategorizeRequest;
  if (!String(body.question ?? '').trim()) throw new Error('enter a question for the categorizer');
  const k = body.settings?.k;
  if (k != null && (!Number.isInteger(k) || k < 1 || k > 20)) throw new Error('number of categories must be 1-20');
  getEmbeddingSet(body.embeddingId);
  return { jobId: startJob((p) => categorize(body, p)) };
}));

// process 7: projection
app.post('/api/project', wrap((req) => {
  const body = req.body as ProjectRequest;
  return { layout: project(body.embeddingId, body.docIds) };
}));

app.get('/api/jobs/:id', wrap((req) => {
  const j = getJob(String(req.params.id));
  if (!j) throw new Error('job not found');
  return j;
}));

// process 9 / 10
app.get('/api/pipelines', wrap(() => listPipelines()));
app.post('/api/pipelines', wrap((req) => ({ id: savePipeline(req.body) })));
app.get('/api/pipelines/:id', wrap((req) => loadPipeline(String(req.params.id))));

const dist = path.resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
