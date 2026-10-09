import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LabeledExample, SegmentLabel } from '../shared/types.ts';
import { defaultExamples, validateExamples } from './mesh/examples.ts';
import { SAMPLES } from './mesh/shapes.ts';
import { resegment, sessions, startSession } from './pipeline.ts';
import { modelModifyMesh } from './stylize.ts';
import { MAX_SEGMENTS, MIN_SEGMENTS } from './mesh/spectral.ts';

const app = express();
app.use(express.json({ limit: '200mb' }));

let examples: LabeledExample[] = defaultExamples();
let examplesSource = 'built-in';

const wrap = (fn: (req: express.Request, res: express.Response) => unknown) => async (req: express.Request, res: express.Response) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

app.get('/api/samples', (_req, res) => res.json(Object.keys(SAMPLES)));

app.get('/api/examples', (_req, res) => res.json({ source: examplesSource, examples }));
app.post('/api/examples', wrap((req) => {
  examples = validateExamples(req.body);
  examplesSource = 'uploaded';
  return { source: examplesSource, count: examples.length };
}));
app.post('/api/examples/reset', wrap(() => {
  examples = defaultExamples();
  examplesSource = 'built-in';
  return { source: examplesSource, count: examples.length };
}));

/** Process 1 start: mesh_1 (upload or sample) + labeled_examples_1. */
app.post('/api/session', wrap((req) => {
  const { sample, name, positions, indices, upAxis } = req.body ?? {};
  if (sample) {
    const gen = SAMPLES[sample];
    if (!gen) throw new Error(`Unknown sample ${sample}`);
    const b = gen();
    return startSession(sample, b.positions, b.indices, 'y', examples);
  }
  if (!Array.isArray(positions) || positions.length < 9 || positions.length % 3) throw new Error('positions must be a flat xyz array');
  if (indices !== undefined && (!Array.isArray(indices) || indices.length % 3)) throw new Error('indices must be a flat array of triangles');
  return startSession(String(name ?? 'uploaded mesh'), positions, indices, upAxis === 'z' ? 'z' : 'y', examples);
}));

const getSession = (req: express.Request) => {
  const s = sessions.get(String(req.params.id));
  if (!s) throw new Error('Session not found — load the mesh again');
  return s;
};

/** Process 2: [human modify] segment_count -> decompose/match/assign. */
app.post('/api/session/:id/resegment', wrap((req) => {
  const k = Number(req.body?.segmentCount);
  if (!Number.isInteger(k) || k < MIN_SEGMENTS || k > MAX_SEGMENTS) throw new Error(`segmentCount must be an integer in ${MIN_SEGMENTS}..${MAX_SEGMENTS}`);
  return resegment(getSession(req), k);
}));

/** [model modify]~ with functionality_labels_2 (human-edited) and style_prompt_1. */
app.post('/api/session/:id/stylize', wrap(async (req) => {
  const s = getSession(req);
  const labels = req.body?.labels as SegmentLabel[];
  const stylePrompt = String(req.body?.stylePrompt ?? '');
  const ids = new Set(s.segmentation.segments.map((x) => x.id));
  if (!Array.isArray(labels) || labels.length !== ids.size || !labels.every((l) => ids.has(l.segmentId) && (l.label === 'functional' || l.label === 'aesthetic')))
    throw new Error('labels must give functional/aesthetic for every current segment');
  return modelModifyMesh({
    objectName: s.name,
    mesh: s.mesh,
    scale: s.scale,
    faceSegments: s.faceSegments,
    segments: s.segmentation.segments,
    labels,
    stylePrompt,
  });
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port} (${examples.length} labelled examples)`));
