// HTTP API. One endpoint per transformation so the client can show each step's progress.
import express from 'express';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import type { CheckId } from '../shared/checks';
import type { CorpusLabel, CorpusRow, Fix, Weights } from '../shared/types';
import { DATA_DIR, DATASET_DIR, saveDataset } from './datasets';
import { evaluateChecks, selectChecks, trainWeights } from './model/ops';
import { assignVerdicts, composeScores } from './tools/compose';
import { executeSpec } from './tools/execute';
import { extractFeatureTable, extractFeatures, FEATURE_NAMES } from './tools/extract';
import { applyFix } from './tools/modify';
import { renderReport } from './tools/translate';

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use('/datasets', express.static(DATASET_DIR));

const readJson = async <T>(file: string, fallback: T): Promise<T> => {
  try { return JSON.parse(await fs.readFile(path.join(DATA_DIR, file), 'utf8')); } catch { return fallback; }
};
const writeJson = (file: string, v: unknown) => fs.writeFile(path.join(DATA_DIR, file), JSON.stringify(v, null, 2));

const route = (fn: (body: any) => Promise<unknown> | unknown) => async (req: express.Request, res: express.Response) => {
  try { res.json(await fn(req.body)); } catch (e: any) {
    console.error(e);
    res.status(400).json({ error: String(e?.message ?? e) });
  }
};

/** r8 arrives as a PNG data URL; store it so the model CLI can read it as a file. */
async function storeImage(dataUrl?: string): Promise<string | undefined> {
  if (!dataUrl) return undefined;
  const m = dataUrl.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);
  if (!m) throw new Error('r8 must be a PNG/JPEG/WebP data URL');
  const buf = Buffer.from(m[2], 'base64');
  const dir = path.join(DATA_DIR, 'tmp');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${crypto.createHash('sha1').update(buf).digest('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
  await fs.writeFile(file, buf);
  return file;
}

// ---- Process 1 --------------------------------------------------------------------------------
app.get('/api/corpus', route(async () => ({
  corpus: await readJson<CorpusRow[]>('corpus.json', []), // r1
  labels: await readJson<CorpusLabel[]>('labels.json', []), // r2
  featureNames: FEATURE_NAMES,
})));
app.post('/api/p1/extract', route(({ corpus }) => ({ featureTable: extractFeatureTable(corpus) }))); // tool_1 extract → r3
app.post('/api/p1/train', route(async ({ featureTable, labels }) => { // model train → r4
  const weights = await trainWeights(featureTable, labels);
  await writeJson('weights.json', weights);
  return { weights };
}));
app.get('/api/weights', route(async () => ({ weights: await readJson<Weights | null>('weights.json', null) })));

// ---- Process 2 inputs -------------------------------------------------------------------------
app.get('/api/examples', route(() => readJson('examples.json', [])));
app.post('/api/datasets', route(async ({ name, rows }) => {
  if (!Array.isArray(rows) || !rows.length) throw new Error('rows must be a non-empty array');
  return { url: await saveDataset(name, rows) };
}));

// ---- Process 2 --------------------------------------------------------------------------------
app.post('/api/p2/extract', route(({ spec, data, fieldMeta }) => extractFeatures(spec, data, fieldMeta))); // → r9 + r10
app.post('/api/p2/select', route(async ({ weights, spec, dataFeatures, chartFeatures, image }) => ({ // → r11*
  selected: await selectChecks({ weights, spec, dataFeatures, chartFeatures, imagePath: await storeImage(image) }),
})));
app.post('/api/p2/evaluate', route(async ({ weights, spec, dataFeatures, chartFeatures, image, selected }) => ({ // → r12
  modelScores: await evaluateChecks(
    { weights, spec, dataFeatures, chartFeatures, imagePath: await storeImage(image) },
    selected as CheckId[],
  ),
})));

// ---- Shared by processes 2 and 4 -------------------------------------------------------------
app.post('/api/execute', route(({ spec }) => executeSpec(spec))); // tool_2 execute → r13
app.post('/api/compose', route(({ modelScores, metricScores }) => ({ combined: composeScores(modelScores, metricScores) }))); // → r14
app.post('/api/assign', route(({ combined }) => ({ verdicts: assignVerdicts(combined) }))); // → r15
app.post('/api/translate', route(async ({ spec, combined, verdicts, specVersion }) => ({ // tool_4 translate → r16
  report: await renderReport(spec, combined, verdicts, specVersion),
})));

// ---- Process 3 --------------------------------------------------------------------------------
app.post('/api/labels', route(async ({ specVersion, spec, verdicts, label }) => { // human assign → r17 (persisted)
  const all = await readJson<any[]>('human_labels.json', []);
  const entry = { at: new Date().toISOString(), specVersion, spec, verdicts, label };
  all.push(entry);
  await writeJson('human_labels.json', all);
  return { saved: entry, count: all.length };
}));
app.get('/api/labels', route(() => readJson('human_labels.json', [])));

// ---- Process 4 --------------------------------------------------------------------------------
app.post('/api/modify', route(({ spec, fix }) => ({ spec: applyFix(spec, fix as Fix) }))); // tool_2 modify → r5_{n+1}

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(DATA_DIR, '..', 'dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
