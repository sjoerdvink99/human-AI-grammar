import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { llmAssign, translateRows } from './ops';

const app = express();
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Process 8: model_2 translate (one batch of rows)
app.post('/api/translate', async (req, res) => {
  try {
    const { rows, aspect } = req.body;
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'rows required' });
    res.json({ embeddings: await translateRows(rows, aspect) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
});

// Process 9: model_3 assign (one batch of rows)
app.post('/api/llm-assign', async (req, res) => {
  try {
    const { rows, examples, labels, mode } = req.body;
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'rows required' });
    res.json({ labels: await llmAssign(rows, examples ?? [], labels ?? [], mode) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
