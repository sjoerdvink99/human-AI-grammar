import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateInstructions, generateResponses, gradeOutputs, judgePairs, MODELS } from './ops.js';

const app = express();
app.use(express.json({ limit: '10mb' }));

const wrap =
  (fn: (body: any) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };

app.get('/api/models', (_req, res) => res.json(MODELS));
app.post('/api/model_1/generate', wrap(generateInstructions)); // r4+r2+r1+r3 → r5
app.post('/api/model_2/generate', wrap(generateResponses)); // r5 (+r13 demos) → r6 / r14
app.post('/api/model_3/evaluate', wrap(judgePairs)); // r5+r6 → r7
app.post('/api/model_4/assign', wrap(gradeOutputs)); // r14+r7 → r15

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
