import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, scoreResponse, extractValue, MODELS } from './llm.js';
import { runJs, runPython } from './execute.js';

const app = express();
app.use(express.json({ limit: '20mb' }));

const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req.body)); }
  catch (e) { res.status(500).json({ error: String(e.message || e) }); }
};

app.get('/api/models', (_req, res) => res.json({ models: MODELS, provider: process.env.PROVIDER || 'claude-cli' }));
// model_1
app.post('/api/generate', wrap(async (b) => ({ text: await generate(b) })));
// model_2
app.post('/api/score', wrap(scoreResponse));
app.post('/api/extract', wrap(extractValue));
// tool execute
app.post('/api/execute', wrap(async ({ language, code, items }) => ({
  results: language === 'python' ? await runPython(code, items) : runJs(code, items),
})));

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
