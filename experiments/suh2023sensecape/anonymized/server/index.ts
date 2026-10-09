import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './operations.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

const routes: Record<string, (input: any) => Promise<unknown>> = {
  answer: ops.answer, // P2
  elaborate: ops.elaborate, // P3
  subtopics: ops.subtopics, // P4, P15
  questions: ops.questions, // P5
  followup: ops.followup, // P6
  'zoom-levels': ops.zoomLevels, // P7
  concept: ops.concept, // P11
  'canvas-title': ops.canvasTitle, // P14
  'broader-topic': ops.broaderTopic, // P17
};

app.post('/api/:op', async (req, res) => {
  const fn = routes[req.params.op];
  if (!fn) return res.status(404).json({ error: 'Unknown operation' });
  const started = Date.now();
  try {
    const result = await fn(req.body ?? {});
    console.log(`[${req.params.op}] ok in ${Date.now() - started}ms`);
    res.json(result);
  } catch (e: any) {
    console.error(`[${req.params.op}] failed:`, e?.message);
    res.status(500).json({ error: e?.message ?? 'Model call failed' });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
