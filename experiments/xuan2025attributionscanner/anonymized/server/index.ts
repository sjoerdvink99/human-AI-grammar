import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as store from './store.ts';
import type { Analysis, Annotation, Job } from './types.ts';
import { modelAssign, modelExtract, tool1ComposeEmbeddings, tool1ExtractSaliency, tool2Project, tool3Cluster } from './pipeline/process1.ts';
import { tool4ExtractRegions, tool4RenderShapes, tool5EvaluateClusters } from './pipeline/process2.ts';
import { tool5RenderOverlay, tool5SelectCluster } from './pipeline/process3.ts';
import { tool6EvaluateAnnotations, validateAnnotation } from './pipeline/process4.ts';
import { tool7Augment, tool7Select, tool7Train } from './pipeline/process5.ts';

const app = express();
app.use(express.json());

// ---------- jobs (long-running model work) ----------
const jobs = new Map<string, Job>();
function startJob(kind: Job['kind'], fn: (log: (m: string) => void, job: Job) => Promise<unknown>): Job {
  const job: Job = { id: randomUUID(), kind, status: 'running', step: 'starting', log: [] };
  jobs.set(job.id, job);
  const log = (m: string) => {
    job.step = m;
    job.log.push(`${new Date().toLocaleTimeString()}  ${m}`);
  };
  fn(log, job)
    .then((r) => {
      job.result = r;
      job.status = 'done';
      log('done');
    })
    .catch((e) => {
      job.status = 'error';
      job.error = String(e?.message ?? e);
      log(`error: ${job.error}`);
    });
  return job;
}
app.get('/api/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.status(404).json({ error: 'no such job' });
  res.json(j);
});

// ---------- datasets / models ----------
app.get('/api/datasets', (_req, res) => {
  res.json(
    store.listDatasets().map((name) => {
      const info = store.loadDataset(name);
      store.getModel(name, 1); // ensure r3_1 exists
      const models = store.listModels(name);
      const runs = store.listAnalyses(name).map((v) => {
        const a = store.loadAnalysis(name, v)!;
        return { modelVersion: v, accuracy: a.overview.overallAccuracy, createdAt: a.createdAt, n: a.imageIds.length };
      });
      return {
        name,
        classes: info.classes,
        concepts: info.concepts,
        counts: { train: info.images.filter((i) => i.split === 'train').length, test: info.images.filter((i) => i.split === 'test').length },
        models,
        runs,
      };
    }),
  );
});

// ---------- process 1 + 2: analyse ----------
export async function analyse(ds: string, version: number, log: (m: string) => void): Promise<Analysis> {
  const info = store.loadDataset(ds);
  const model = store.getModel(ds, version);
  log(`process 1: model extract (r3 v${version})`);
  const feats = await modelExtract(info, model, log);
  log('process 1: model assign');
  const preds = await modelAssign(info, feats, log);
  const test = info.images.filter((i) => i.split === 'test');
  const imageIds = test.map((i) => i.id);
  const features = imageIds.map((id) => feats[id]);
  const predictions = imageIds.map((id) => preds[id].label);
  const confidences = imageIds.map((id) => preds[id].confidence);
  log('process 1: tool_1 extract / compose, tool_2 translate, tool_3 assign');
  const saliency = tool1ExtractSaliency(features, predictions);
  const embeddings = tool1ComposeEmbeddings(features);
  const projection = tool2Project(embeddings);
  const clusters = tool3Cluster(embeddings);
  log('process 2: tool_5 evaluate, tool_4 extract / translate');
  const labels = test.map((i) => i.label);
  const clusterStats = tool5EvaluateClusters(clusters, predictions, confidences, labels, embeddings, info.concepts);
  const regions = tool4ExtractRegions(projection, clusters);
  const shapes = tool4RenderShapes(regions, clusterStats);
  const overallAccuracy = predictions.filter((p, i) => p === labels[i]).length / predictions.length;
  const a: Analysis = {
    dataset: ds,
    modelVersion: version,
    createdAt: new Date().toISOString(),
    imageIds,
    features,
    predictions,
    confidences,
    saliency,
    embeddings,
    projection,
    clusters,
    overview: { clusterStats, regions, shapes, overallAccuracy },
  };
  store.saveAnalysis(a);
  // Annotations refer to cluster ids of this analysis; a fresh analysis starts with none.
  store.saveAnnotations(ds, version, []);
  return a;
}

app.post('/api/analyse', (req, res) => {
  const { dataset, modelVersion } = req.body as { dataset: string; modelVersion: number };
  res.json(startJob('analyse', async (log) => (await analyse(dataset, modelVersion, log)).modelVersion));
});

app.get('/api/runs/:ds/:v', (req, res) => {
  const a = store.loadAnalysis(req.params.ds, Number(req.params.v));
  if (!a) return res.status(404).json({ error: 'no analysis for this model version yet' });
  const info = store.loadDataset(a.dataset);
  const byId = new Map(info.images.map((i) => [i.id, i]));
  res.json({
    ...a,
    points: a.imageIds.map((id, i) => ({
      id,
      x: a.projection[i][0],
      y: a.projection[i][1],
      cluster: a.clusters[i],
      label: byId.get(id)!.label,
      prediction: a.predictions[i],
      confidence: a.confidences[i],
      url: `/images/${a.dataset}/${byId.get(id)!.file}`,
    })),
  });
});

// ---------- process 3: inspect ----------
app.get('/api/runs/:ds/:v/clusters/:c', (req, res) => {
  const a = store.loadAnalysis(req.params.ds, Number(req.params.v));
  if (!a) return res.status(404).json({ error: 'no analysis' });
  res.json(tool5SelectCluster(a, store.loadDataset(a.dataset), Number(req.params.c)));
});
app.get('/api/overlay/:ds/:v/:id.png', async (req, res) => {
  const a = store.loadAnalysis(req.params.ds, Number(req.params.v));
  const i = a?.imageIds.indexOf(req.params.id) ?? -1;
  if (!a || i < 0) return res.status(404).end();
  res.type('png').send(await tool5RenderOverlay(store.loadDataset(a.dataset), req.params.id, a.saliency[i]));
});

// ---------- process 4: annotate ----------
function annotationsResponse(ds: string, v: number) {
  const a = store.loadAnalysis(ds, v)!;
  const anns = store.loadAnnotations(ds, v);
  return { annotations: anns, scores: tool6EvaluateAnnotations(anns, a, store.loadDataset(ds)) };
}
app.get('/api/annotations/:ds/:v', (req, res) => {
  if (!store.loadAnalysis(req.params.ds, Number(req.params.v))) return res.status(404).json({ error: 'no analysis' });
  res.json(annotationsResponse(req.params.ds, Number(req.params.v)));
});
app.post('/api/annotations/:ds/:v', (req, res) => {
  const { ds } = req.params;
  const v = Number(req.params.v);
  const a = store.loadAnalysis(ds, v);
  if (!a) return res.status(404).json({ error: 'no analysis' });
  const body = req.body as Partial<Annotation>;
  const err = validateAnnotation(body, a, store.loadDataset(ds));
  if (err) return res.status(400).json({ error: err });
  const anns = store.loadAnnotations(ds, v);
  const ann: Annotation = {
    id: body.id ?? randomUUID(),
    cluster: body.cluster!,
    name: body.name!.trim(),
    verdict: body.verdict!,
    concepts: body.concepts!,
    note: body.note ?? '',
    updatedAt: new Date().toISOString(),
  };
  const idx = anns.findIndex((x) => x.id === ann.id);
  if (idx >= 0) anns[idx] = ann; // [human modify]
  else anns.push(ann); // [human assign]
  store.saveAnnotations(ds, v, anns);
  res.json(annotationsResponse(ds, v));
});
app.delete('/api/annotations/:ds/:v/:id', (req, res) => {
  const { ds, id } = req.params;
  const v = Number(req.params.v);
  store.saveAnnotations(ds, v, store.loadAnnotations(ds, v).filter((x) => x.id !== id));
  res.json(annotationsResponse(ds, v));
});

// ---------- process 5: fix & retrain ----------
app.post('/api/fix', (req, res) => {
  const { dataset, modelVersion } = req.body as { dataset: string; modelVersion: number };
  const a = store.loadAnalysis(dataset, modelVersion);
  if (!a) return res.status(404).json({ error: 'no analysis' });
  const info = store.loadDataset(dataset);
  const anns = store.loadAnnotations(dataset, modelVersion);
  const scores = tool6EvaluateAnnotations(anns, a, info);
  const sel = tool7Select(a, info, anns, scores);
  if (!sel.length) return res.status(400).json({ error: 'no images selected: annotate at least one cluster as "spurious" with its concept(s)' });
  res.json(
    startJob('fix', async (log) => {
      log(`process 5: tool_7 select → ${sel.length} images`);
      const aug = await tool7Augment(info, a, sel, log);
      const model = store.getModel(dataset, modelVersion);
      const next = Math.max(...store.listModels(dataset).map((m) => m.version)) + 1;
      log(`process 5: tool_7 train → r3 v${next}`);
      const m2 = await tool7Train(info, model, a, aug, next, log);
      store.saveModel(dataset, m2);
      return m2.version;
    }),
  );
});

// ---------- static ----------
app.use('/images/:ds', (req, res, next) => express.static(store.imageDir(req.params.ds))(req, res, next));
app.use('/augmented/:ds', (req, res, next) => express.static(store.augmentedDir(req.params.ds))(req, res, next));
const dist = path.resolve('dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
if (!process.env.NO_LISTEN) app.listen(PORT, () => console.log(`System X API on http://localhost:${PORT}`));
export { app };
