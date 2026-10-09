import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_CHOICES, type AnalyzeRequest, type AnalyzeResponse } from '../shared/types.js';
import { composePrompts, ValidationError } from './compose.js';
import { predictMasked } from './predict.js';
import { assignClusters } from './cluster.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/models', (_req, res) => res.json(MODEL_CHOICES));

/** Process 1: [tool_1 compose] -> [model predict] -> [tool_2 assign]. [tool_1 translate] runs in the client views. */
app.post('/api/analyze', async (req, res) => {
  try {
    const body = req.body as AnalyzeRequest;
    if (!MODEL_CHOICES.includes(body.modelChoice)) throw new ValidationError('Unknown model choice.');
    const topK = Math.round(Number(body.analysisSettings?.topK));
    const clusterCount = Math.round(Number(body.analysisSettings?.clusterCount));
    if (!(topK >= 3 && topK <= 30)) throw new ValidationError('Top-k must be between 3 and 30.');
    if (!(clusterCount >= 2 && clusterCount <= 20)) throw new ValidationError('Cluster count must be between 2 and 20.');
    const analysisSettings = { topK, clusterCount };
    const prompts = composePrompts(body.promptGrid ?? { templates: [], subjects: [] });
    const predictions = await predictMasked(prompts, body.modelChoice, analysisSettings);
    const clusterAssignments = assignClusters(predictions, clusterCount);
    const out: AnalyzeResponse = { prompts, predictions, clusterAssignments, modelChoice: body.modelChoice, analysisSettings };
    res.json(out);
  } catch (e) {
    const status = e instanceof ValidationError ? 400 : 502;
    res.status(status).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
