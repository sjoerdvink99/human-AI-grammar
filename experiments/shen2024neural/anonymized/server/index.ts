import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './model';
import { OPERATIONS, OutputError } from './prompts';

const app = express();
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, operations: Object.keys(OPERATIONS) }));

// POST /api/model/:role/:op — runs one model operation of the design.
app.post('/api/model/:role/:op', async (req, res) => {
  const key = `${req.params.role}/${req.params.op}`;
  const op = OPERATIONS[key];
  if (!op) return res.status(404).json({ error: `unknown operation ${key}` });
  let request;
  try {
    request = op.build(req.body ?? {});
  } catch (e) {
    return res.status(400).json({ error: (e as Error).message });
  }
  const started = Date.now();
  let lastError = '';
  // Generative outputs are validated; one retry with the validation error appended.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const prompt = attempt === 0 ? request.prompt : `${request.prompt}\n\nYour previous answer was rejected: ${lastError}. Follow the output format exactly.`;
      const text = await callModel({ ...request, prompt });
      const output = op.parse(text, req.body);
      console.log(`[model] ${key} ok in ${Date.now() - started} ms (attempt ${attempt + 1})`);
      return res.json(output);
    } catch (e) {
      lastError = (e as Error).message;
      console.warn(`[model] ${key} attempt ${attempt + 1} failed: ${lastError}`);
      if (!(e instanceof OutputError)) break;
    }
  }
  res.status(502).json({ error: lastError });
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`Scene Studio server on http://localhost:${port}`));
