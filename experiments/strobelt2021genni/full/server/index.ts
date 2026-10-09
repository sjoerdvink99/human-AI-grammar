import express from 'express';
import path from 'node:path';
import { model1Generate, model1GenerateBatch, model2Assign } from './models.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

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

// process 1 & 3: [model_1 generate]~ (free, or along a beam path)
app.post('/api/generate', wrap((b) => model1Generate(b.input, b.graph ?? null, b.cont)));
// process 5 & 6: [model_1 generate]~ over a collection under the constraint graph
app.post('/api/generate-batch', wrap((b) => model1GenerateBatch(b.inputs, b.graph ?? null)));
// process 2: [model_2 assign]
app.post('/api/assign', wrap((b) => model2Assign(b.input, b.text)));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
