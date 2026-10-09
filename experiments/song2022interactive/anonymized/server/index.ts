import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { loadCollection } from './collection.ts';
import { embedGraphs, embedNodes, matchGraphs, matchNodes } from './models.ts';
import type { Graph, GraphEmbedding, NodeEmbedding, QueryGraph } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));

// Shared state produced by process 1.
const state: {
  r1: Graph[];
  r2: GraphEmbedding[] | null;
  r3: NodeEmbedding[] | null;
  status: { r2: 'pending' | 'done' | 'error'; r3: 'pending' | 'done' | 'error'; error?: string };
} = { r1: loadCollection(), r2: null, r3: null, status: { r2: 'pending', r3: 'pending' } };

/** Process 1 runs when the server starts (and again when a new collection is uploaded). */
function runProcess1() {
  state.r2 = state.r3 = null;
  state.status = { r2: 'pending', r3: 'pending' };
  const r1 = state.r1;
  embedGraphs(r1) // [model_1 translate]
    .then((r2) => {
      if (state.r1 === r1) (state.r2 = r2), (state.status.r2 = 'done');
    })
    .catch((e) => ((state.status.r2 = 'error'), (state.status.error = String(e.message ?? e))));
  embedNodes(r1) // [model_2 translate]
    .then((r3) => {
      if (state.r1 === r1) (state.r3 = r3), (state.status.r3 = 'done');
    })
    .catch((e) => ((state.status.r3 = 'error'), (state.status.error = String(e.message ?? e))));
}
runProcess1();

app.get('/api/process1', (_req, res) => res.json(state));
app.post('/api/process1/retry', (_req, res) => {
  runProcess1();
  res.json({ ok: true });
});
app.post('/api/collection', (req, res) => {
  const graphs = req.body as Graph[];
  if (!Array.isArray(graphs) || !graphs.every((g) => g.id && Array.isArray(g.nodes) && Array.isArray(g.edges)))
    return res.status(400).json({ error: 'expected Graph[] with id, nodes, edges' });
  state.r1 = graphs.map((g) => ({ ...g, name: g.name ?? g.id, family: g.family ?? '—' }));
  runProcess1();
  res.json({ ok: true, count: graphs.length });
});

const wrap =
  (fn: (body: any) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body));
    } catch (e: any) {
      console.error(e);
      res.status(500).json({ error: String(e?.message ?? e) });
    }
  };

/** [model_1 match]: { query, candidateIds } → matches among the candidates (r8 / r20 / r22) */
app.post(
  '/api/model1/match',
  wrap(async ({ query, candidateIds }: { query: QueryGraph; candidateIds?: string[] }) => {
    if (!state.r2) throw new Error('graph embeddings (r2) not ready');
    if (!query?.nodes?.length) throw new Error('empty query');
    const ids = candidateIds ? new Set(candidateIds) : null;
    const candidates = state.r1.filter((g) => !ids || ids.has(g.id));
    return { matches: await matchGraphs(query, candidates, state.r2) };
  }),
);

/** [model_2 match]: { query, graphIds } → node correspondence scores (r9 / r23) */
app.post(
  '/api/model2/match',
  wrap(async ({ query, graphIds }: { query: QueryGraph; graphIds: string[] }) => {
    if (!state.r3) throw new Error('node embeddings (r3) not ready');
    const ids = new Set(graphIds);
    const graphs = state.r1.filter((g) => ids.has(g.id));
    if (!graphs.length) return { scores: [] };
    return { scores: await matchNodes(query, graphs, state.r3) };
  }),
);

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
