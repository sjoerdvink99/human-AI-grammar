import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateGlobal, generateTextFirst, modifyLocal } from './model.ts';
import { isProxyAllowed, searchImages } from './search.ts';

const app = express();
app.use(express.json({ limit: '40mb' }));

// Process 1 — [tool_3 match]
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (!q) return void res.status(400).json({ error: 'Empty query' });
  try {
    res.json({ results: await searchImages(q, Number(req.query.page) || 1) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

app.get('/api/proxy', async (req, res) => {
  const url = String(req.query.url ?? '');
  if (!/^https?:\/\//.test(url) || !isProxyAllowed(url)) return void res.status(403).end();
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'system-x-prototype/0.1' } });
    const type = r.headers.get('content-type') ?? '';
    if (!r.ok || !type.startsWith('image/')) return void res.status(502).end();
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.status(502).end();
  }
});

const isPng = (s: unknown): s is string => typeof s === 'string' && s.startsWith('data:image/png;base64,');

// Processes 7, 8, 9 — model steps
app.post('/api/generate', async (req, res) => {
  const b = req.body ?? {};
  try {
    let svg: string;
    if (b.mode === 'global') {
      const { image_input, color_control, edge_control, softedge_control } = b;
      if (![image_input, color_control, edge_control, softedge_control].every(isPng))
        return void res.status(400).json({ error: 'Missing control images' });
      svg = await generateGlobal({ image_input, color_control, edge_control, softedge_control });
    } else if (b.mode === 'local') {
      if (!isPng(b.canvas) || !isPng(b.mask)) return void res.status(400).json({ error: 'Missing canvas or mask' });
      svg = await modifyLocal({ canvas: b.canvas, mask: b.mask });
    } else if (b.mode === 'text') {
      if (typeof b.text_prompt !== 'string' || !b.text_prompt.trim())
        return void res.status(400).json({ error: 'Text-first generation needs a text prompt' });
      if (!isPng(b.color_control) || !isPng(b.edge_control))
        return void res.status(400).json({ error: 'Missing control images' });
      svg = await generateTextFirst({
        text_prompt: b.text_prompt.slice(0, 2000),
        color_control: b.color_control,
        edge_control: b.edge_control,
      });
    } else {
      return void res.status(400).json({ error: 'Unknown mode' });
    }
    res.json({ svg });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT) || 8787;
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
