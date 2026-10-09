import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGraphDatabase } from './dataset';
import { alignAndAssign, approximateSearch, model1Match, model1Translate, model2Translate } from './pipeline';
import { buildDatabaseOverview } from '../shared/pca';
import {
  APPROXIMATE_MODES,
  type AlignmentEmbedding,
  type ApproximateMode,
  type Graph,
  type Match,
  type MatchEmbedding,
  type OverviewPoint,
  type QueryGraph,
} from '../shared/types';

const here = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(here, 'cache');
fs.mkdirSync(CACHE, { recursive: true });

// graph_database_1
const graphDatabase: Graph[] = buildGraphDatabase();
const dbById = new Map(graphDatabase.map((g) => [g.id, g]));

// Process 1 state
const p1 = {
  phase: 'idle' as 'idle' | 'model_1 translate' | 'model_2 translate' | 'tool translate' | 'ready' | 'error',
  error: null as string | null,
  matchEmbeddings: [] as MatchEmbedding[],
  alignmentEmbeddings: [] as AlignmentEmbedding[],
  databaseOverview: [] as OverviewPoint[],
};

function readCache<T>(name: string, check: (x: T) => boolean): T | null {
  const f = path.join(CACHE, name);
  if (!fs.existsSync(f)) return null;
  try {
    const v = JSON.parse(fs.readFileSync(f, 'utf8')) as T;
    return check(v) ? v : null;
  } catch {
    return null;
  }
}

/** Process 1: embed the database once (cached to disk), then build the overview. */
async function runProcess1() {
  try {
    p1.error = null;
    const ids = new Set(graphDatabase.map((g) => g.id));
    p1.phase = 'model_1 translate';
    p1.matchEmbeddings =
      readCache<MatchEmbedding[]>('match_embeddings.json', (v) => v.length === ids.size && v.every((e) => ids.has(e.graphId))) ??
      (await model1Translate(graphDatabase));
    fs.writeFileSync(path.join(CACHE, 'match_embeddings.json'), JSON.stringify(p1.matchEmbeddings));

    p1.phase = 'model_2 translate';
    const nNodes = graphDatabase.reduce((s, g) => s + g.nodes.length, 0);
    p1.alignmentEmbeddings =
      readCache<AlignmentEmbedding[]>('alignment_embeddings.json', (v) => v.length === nNodes && v.every((e) => ids.has(e.graphId))) ??
      (await model2Translate(graphDatabase));
    fs.writeFileSync(path.join(CACHE, 'alignment_embeddings.json'), JSON.stringify(p1.alignmentEmbeddings));

    p1.phase = 'tool translate';
    p1.databaseOverview = buildDatabaseOverview(graphDatabase, p1.matchEmbeddings);
    p1.phase = 'ready';
  } catch (e) {
    p1.phase = 'error';
    p1.error = (e as Error).message;
    console.error(e);
  }
}

const app = express();
app.use(express.json({ limit: '5mb' }));

app.get('/api/database', (_req, res) => {
  res.json({
    graphDatabase,
    status: { phase: p1.phase, error: p1.error },
    databaseOverview: p1.databaseOverview,
    matchEmbeddings: p1.matchEmbeddings,
  });
});

app.post('/api/preprocess', (_req, res) => {
  if (p1.phase !== 'ready' && !['model_1 translate', 'model_2 translate', 'tool translate'].includes(p1.phase)) void runProcess1();
  res.json({ phase: p1.phase });
});

function requireReady(res: express.Response): boolean {
  if (p1.phase === 'ready') return true;
  res.status(409).json({ error: `database embeddings not ready (${p1.phase})` });
  return false;
}

function validQuery(q: unknown): q is QueryGraph {
  const x = q as QueryGraph;
  return !!x && typeof x.sourceGraphId === 'string' && Array.isArray(x.nodes) && x.nodes.length > 0 && Array.isArray(x.edges);
}

const wrap = (fn: (req: express.Request, res: express.Response) => Promise<void>) => (req: express.Request, res: express.Response) =>
  fn(req, res).catch((e) => {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  });

/** Process 3: model_1 match -> model_2 match -> tool assign (tool translate happens in the client views). */
app.post(
  '/api/search',
  wrap(async (req, res) => {
    if (!requireReady(res)) return;
    const query = req.body.query;
    if (!validQuery(query)) return void res.status(400).json({ error: 'query_graph must have at least one node' });
    const matches = await model1Match(query, graphDatabase, p1.matchEmbeddings);
    const { alignmentScores, correspondences } = await alignAndAssign(query, matches.slice(0, 30), dbById, p1.alignmentEmbeddings);
    res.json({ query, matches, alignmentScores, correspondences });
  }),
);

/** Process 6: approximate search loop. */
app.post(
  '/api/approximate',
  wrap(async (req, res) => {
    if (!requireReady(res)) return;
    const { query, matches, mode } = req.body as { query: QueryGraph; matches: Match[]; mode: ApproximateMode };
    if (!validQuery(query)) return void res.status(400).json({ error: 'invalid query' });
    if (!APPROXIMATE_MODES.includes(mode)) return void res.status(400).json({ error: `approximate_mode must be one of ${APPROXIMATE_MODES.join(', ')}` });
    const result = await approximateSearch(query, Array.isArray(matches) ? matches : [], mode, graphDatabase, p1.matchEmbeddings, (m) => console.log('[approx]', m));
    res.json(result);
  }),
);

/** Process 7: model_2 match -> tool assign over approximate matches. */
app.post(
  '/api/approximate/align',
  wrap(async (req, res) => {
    if (!requireReady(res)) return;
    const { query, matches } = req.body as { query: QueryGraph; matches: Match[] };
    if (!validQuery(query) || !Array.isArray(matches)) return void res.status(400).json({ error: 'invalid request' });
    res.json(await alignAndAssign(query, matches.slice(0, 40), dbById, p1.alignmentEmbeddings));
  }),
);

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(here, '..', 'dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => {
  console.log(`server on http://localhost:${PORT}`);
  void runProcess1(); // Process 1 runs once at startup
});
