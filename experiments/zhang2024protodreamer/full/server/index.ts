import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { model1Generate, model2Modify, model3Modify } from './models.js';

const app = express();
app.use(express.json({ limit: '60mb' }));

const route =
  (fn: (body: any) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: (e as Error).message });
    }
  };

// [model_1 generate]~  styled_prompt + captured_image -> initial_scheme
app.post('/api/model1/generate', route(model1Generate));
// [model_2 modify]~  base + masks + prompts (+ control weight) -> candidate / regenerated scheme
app.post('/api/model2/inpaint', route(model2Modify));
// [model_3 modify]~  scheme + anchors + displacements -> adjusted_scheme
app.post('/api/model3/drag', route(model3Modify));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*any}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
const server = app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
server.requestTimeout = 0;
server.headersTimeout = 0;
server.setTimeout(0);
