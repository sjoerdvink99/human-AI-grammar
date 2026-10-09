import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { extractSteps, extractObjects } from './extract.js';
import { detectObjects } from './detect.js';

const app = express();
app.use(express.json({ limit: '80mb' }));

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
};

function checkTranscript(body) {
  if (!Array.isArray(body.transcript) || body.transcript.length === 0) throw new Error('transcript_1 is required');
}

// P1.1 [model_1 extract]~ -> steps_1
app.post('/api/extract/steps', wrap(async (b) => {
  checkTranscript(b);
  return { steps: await extractSteps(b) };
}));

// P2.1 [model_1 extract]~ -> objects_1
app.post('/api/extract/objects', wrap(async (b) => {
  checkTranscript(b);
  return { objects: await extractObjects(b) };
}));

// P2.2 [model_3 extract] -> object_regions_1
app.post('/api/detect', wrap(async (b) => {
  if (!Array.isArray(b.frames)) throw new Error('frames required');
  return { regions: await detectObjects(b) };
}));

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3101);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
