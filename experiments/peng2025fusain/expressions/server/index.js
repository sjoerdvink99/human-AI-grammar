import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchImages, proxyImage } from './search.js';
import { generateFromCanvas, generateFromPrompt, inpaint } from './generate.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '40mb' }));
app.use(express.static(path.join(root, '..', 'public')));

const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    console.error(`[${req.path}]`, e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
};

// Process 1 — tool_3 match
app.get('/api/search', wrap(async (req, res) => {
  res.json({ results: await searchImages(req.query.q) });
}));

app.get('/api/image', wrap(async (req, res) => {
  const { type, buf } = await proxyImage(String(req.query.url || ''));
  res.set('Content-Type', type).set('Cache-Control', 'public, max-age=86400').send(buf);
}));

// Process 7 (mode=canvas) and process 9 (mode=prompt) — model generate~
app.post('/api/generate', wrap(async (req, res) => {
  const b = req.body || {};
  const svg = b.mode === 'prompt'
    ? await generateFromPrompt(b)
    : await generateFromCanvas(b);
  res.json({ svg });
}));

// Process 8 — model modify~
app.post('/api/inpaint', wrap(async (req, res) => {
  res.json({ svg: await inpaint(req.body || {}) });
}));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
