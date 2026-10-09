import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, hashDatabase, loadDatabase } from './data';
import { model1Match, model1Translate, model2Match, model2Translate } from './models';
import { buildOverview } from '../shared/tools';
import type { Graph, PreparedDatabase, PrepareStatus } from '../shared/types';

const app = express();
app.use(express.json({ limit: '5mb' }));

const db = loadDatabase();
const byId = new Map(db.map((g) => [g.id, g]));
const CACHE = path.join(DATA_DIR, 'cache', 'prepared.json');
let prepared: PreparedDatabase | null = null;
let status: PrepareStatus = { stage: 'idle', progress: 0 };

/** Process 1 — Prepare graph database. Runs automatically before interactive search. */
async function prepare(force = false) {
  const hash = hashDatabase(db);
  if (!force && fs.existsSync(CACHE)) {
    const cached: PreparedDatabase = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    if (cached.hash === hash) {
      prepared = cached;
      status = { stage: 'ready', progress: 1, message: 'loaded precomputed embeddings from cache' };
      return;
    }
  }
  try {
    prepared = null;
    status = { stage: 'model_1 translate', progress: 0 };
    const matchEmbeddings = await model1Translate(db, (p) => (status.progress = p));
    status = { stage: 'model_2 translate', progress: 0 };
    const alignmentEmbeddings = await model2Translate(db, (p) => (status.progress = p));
    status = { stage: 'tool translate', progress: 0 };
    const overview = buildOverview(db, matchEmbeddings);
    prepared = { hash, matchEmbeddings, alignmentEmbeddings, overview };
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify(prepared));
    status = { stage: 'ready', progress: 1 };
  } catch (e) {
    status = { stage: 'error', progress: 0, message: (e as Error).message };
    console.error('prepare failed', e);
  }
}

const requireReady = (res: express.Response) => {
  if (!prepared) {
    res.status(409).json({ error: 'database is not prepared yet' });
    return false;
  }
  return true;
};

app.get('/api/database', (_req, res) => res.json(db));
app.get('/api/prepare', (_req, res) => res.json({ status, overview: prepared?.overview ?? null, matchEmbeddings: prepared?.matchEmbeddings ?? null }));
app.post('/api/prepare', (req, res) => {
  if (status.stage.includes('translate')) return res.json({ status });
  void prepare(Boolean(req.body?.force));
  res.json({ status });
});

/** [model_1 match] (processes 3 and 6). Body: { query, exclude?: string[] } */
app.post('/api/match', async (req, res) => {
  if (!requireReady(res)) return;
  try {
    const query: Graph = req.body.query;
    if (!query?.nodes?.length) return res.status(400).json({ error: 'query graph is empty' });
    const exclude = new Set<string>(req.body.exclude ?? []);
    const candidates = db.filter((g) => !exclude.has(g.id));
    const matches = await model1Match(query, candidates, prepared!.matchEmbeddings);
    res.json({ matches });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** [model_2 match] (processes 3 and 7). Body: { pairs: [{ query, graphId }] } */
app.post('/api/align', async (req, res) => {
  if (!requireReady(res)) return;
  try {
    const pairs = (req.body.pairs as { query: Graph; graphId: string }[])
      .filter((p) => byId.has(p.graphId))
      .map((p) => ({ query: p.query, target: byId.get(p.graphId)! }));
    const scores = await model2Match(pairs, prepared!.alignmentEmbeddings);
    res.json({ scores });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(process.cwd(), 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => {
  console.log(`System X server on http://localhost:${PORT}`);
  void prepare();
});
