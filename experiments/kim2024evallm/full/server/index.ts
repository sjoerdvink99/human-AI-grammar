import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { Editable, ExperimentSettings, GroundTruth } from '../shared/types';
import { parseDatasetFile, parseUploadedPairs } from '../shared/parse';
import { EXAMPLE_INPUTS, EXAMPLE_TASK } from '../shared/examples';
import { embedTexts } from './embed';
import { kmeans } from './cluster';
import { diverseSample } from './sampling';
import { reviewCriteria } from './llm-steps';
import { startRun, startUploadRun } from './runs';
import { setValidationSamples, startValidation } from './validation';
import { startExperiment } from './experiments';
import { emptyWorkspace, getWorkspace, replaceWorkspace, save } from './store';

const app = express();
app.use(express.json({ limit: '25mb' }));

const route =
  (fn: (req: express.Request, res: express.Response) => unknown) =>
  async (req: express.Request, res: express.Response) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  };

app.get('/api/workspace', route(() => getWorkspace()));

app.post('/api/workspace/reset', route(() => {
  replaceWorkspace(emptyWorkspace());
  return getWorkspace();
}));

/** Human-edited representations: task, criteria, prompt_templates, evaluation_settings, sampled_inputs. */
app.put('/api/editable', route((req) => {
  const body = req.body as Partial<Editable>;
  const ws = getWorkspace();
  if (typeof body.task === 'string') ws.task = body.task;
  if (Array.isArray(body.criteria)) ws.criteria = body.criteria;
  if (Array.isArray(body.promptTemplates)) ws.promptTemplates = body.promptTemplates;
  if (body.evaluationSettings) ws.evaluationSettings = body.evaluationSettings;
  if (Array.isArray(body.sampledInputIds)) ws.sampledInputIds = body.sampledInputIds;
  save();
}));

/** Upload → dataset_inputs, then process 3: model_3 translate (embed) → tool_2 assign (cluster). */
function loadDataset(texts: string[]) {
  const ws = getWorkspace();
  ws.dataset = {
    inputs: texts.map((text, i) => ({ id: `in-${i}`, text })),
    clusters: [],
    embeddingMethod: '',
    status: 'embedding',
  };
  ws.sampledInputIds = [];
  save();
  const dataset = ws.dataset;
  void (async () => {
    try {
      const { vectors, method } = await embedTexts(texts);
      dataset.clusters = kmeans(vectors);
      dataset.embeddingMethod = method;
      dataset.status = 'ready';
    } catch (err) {
      dataset.status = 'error';
      dataset.error = (err as Error).message;
    }
    save();
  })();
  return ws.dataset;
}

app.post('/api/dataset', route((req) => {
  const { filename, content } = req.body as { filename: string; content: string };
  const texts = parseDatasetFile(filename, content);
  if (!texts.length) throw new Error('No inputs found in file.');
  return loadDataset(texts);
}));

app.post('/api/dataset/example', route(() => {
  const ws = getWorkspace();
  if (!ws.task.trim()) ws.task = EXAMPLE_TASK;
  return loadDataset(EXAMPLE_INPUTS);
}));

/** Process 4: tool_1 select — diverse sampling across clusters. */
app.post('/api/dataset/sample-diverse', route((req) => {
  const ws = getWorkspace();
  if (ws.dataset.status !== 'ready') throw new Error('Clustering has not finished yet.');
  const count = Number(req.body?.count ?? 5);
  const ids = diverseSample(ws.dataset.inputs, ws.dataset.clusters, count).map((x) => x.id);
  ws.sampledInputIds = ids;
  save();
  return { sampledInputIds: ids };
}));

/** Process 7: tool_1 compose → model_2 generate~ (revision_suggestions). */
app.post('/api/criteria/review', route(async () => {
  const ws = getWorkspace();
  const criteria = ws.criteria.filter((c) => c.name.trim() || c.description.trim());
  if (!criteria.length) throw new Error('No criteria to review.');
  return { suggestions: await reviewCriteria(ws.evaluationSettings.evaluatorModel, ws.task, criteria) };
}));

app.post('/api/runs', route(() => startRun()));

app.post('/api/uploads', route((req) => {
  const { filename, content } = req.body as { filename: string; content: string };
  return startUploadRun(parseUploadedPairs(filename, content));
}));

app.put('/api/validation/samples', route((req) => setValidationSamples(req.body.selection ?? [])));
app.put('/api/validation/ground-truth', route((req) => {
  getWorkspace().validation.groundTruth = req.body.groundTruth as GroundTruth;
  save();
}));
app.post('/api/validation/run', route(() => startValidation()));

app.post('/api/experiments', route((req) => startExperiment(req.body as ExperimentSettings)));

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
