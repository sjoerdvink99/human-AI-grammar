import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { Bootstrap, InterpretivePath, MetapathStrategy } from '../shared/types.ts';
import { P1_STEPS, Store } from './pipeline/run.ts';

const store = new Store();
store.load();

const app = express();
app.use(express.json({ limit: '5mb' }));

const wrap =
  (fn: (req: express.Request, res: express.Response) => unknown) => async (req: express.Request, res: express.Response) => {
    try {
      const out = await fn(req, res);
      if (out !== undefined) res.json(out);
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  };


app.get('/api/bootstrap', wrap((): Bootstrap => {
  const { sl, proteinKg, sequences, descriptions } = store.inputs;
  const job = store.jobStatus();
  const steps = job?.kind === 'prepare' ? job.steps : P1_STEPS.map((s) => ({ ...s, status: store.base ? ('done' as const) : ('pending' as const) }));
  const nodes = store.active?.kg.nodes ?? proteinKg.nodes;
  return {
    ready: !!store.base,
    steps,
    descriptionFeatureSource: store.base?.descSource,
    diseases: sl.diseases,
    geneDiseases: sl.geneDiseases,
    nodes,
    activeVersion: store.base?.activeVersion ?? null,
    versions: [...store.versions.values()].map((v) => v.summary).sort((a, b) => a.id - b.id),
    inputs: { genes: sl.genes.length, slPairs: sl.pairs.length, kgNodes: proteinKg.nodes.length, kgEdges: proteinKg.edges.length, sequences: Object.keys(sequences).length, descriptions: Object.keys(descriptions).length },
  };
}));

app.post('/api/prepare', wrap((req) => {
  if (store.jobStatus()?.running) throw new Error('a job is already running');
  void store.prepare(!!req.body?.force);
  return { started: true };
}));

app.get('/api/status', wrap(() => store.jobStatus() ?? { running: false, steps: [], log: [] }));

app.get('/api/versions/:id', wrap((req) => store.versionData(Number(req.params.id))));

app.post('/api/versions/active', wrap((req) => {
  store.setActive(Number(req.body.id));
  return { activeVersion: Number(req.body.id) };
}));

app.get('/api/paths', wrap((req) => store.pathsFor(Number(req.query.v), String(req.query.a), String(req.query.b))));

app.get('/api/metapaths', wrap((req) => store.metapathStats(Number(req.query.v))));

app.get('/api/metapath-examples', wrap((req) => store.metapathExamples(Number(req.query.v), String(req.query.metapath))));

app.post('/api/metapath-summary', wrap((req) => store.metapathSummary(Number(req.body.v), req.body.path as InterpretivePath)));

app.post('/api/strategy/preview', wrap((req) => store.previewStrategy(Number(req.body.v), req.body.strategy as MetapathStrategy)));

app.post('/api/retrain', wrap(async (req) => {
  const { v, strategy, note } = req.body as { v: number; strategy: MetapathStrategy; note: string };
  if (!note || !String(note).trim()) throw new Error('an operation note is required');
  await store.retrain(Number(v), strategy, String(note));
  return { started: true };
}));

app.post('/api/group-paths', wrap((req) => {
  const { v, primary, genes } = req.body as { v: number; primary: string; genes: string[] };
  return Object.fromEntries(genes.filter((g) => g !== primary).map((g) => [g, store.pathsFor(Number(v), primary, g)]));
}));

app.get('/api/gene/:id', wrap((req) => {
  const g = String(req.params.id);
  const { sequences, descriptions, sl } = store.inputs;
  if (!descriptions[g]) throw new Error('unknown gene');
  return {
    id: g,
    description: descriptions[g],
    sequence: sequences[g],
    diseases: sl.geneDiseases[g],
    knownPartners: sl.pairs.filter((p) => p.a === g || p.b === g).map((p) => (p.a === g ? p.b : p.a)),
    descriptionFeatures: store.base?.descriptionFeatures[g] ?? null,
  };
}));

const dist = path.resolve(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
