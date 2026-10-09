import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modifyCaption, modifySuggestions } from './model';

const app = express();
app.use(express.json({ limit: '2mb' }));

const isStrings = (a: unknown): a is string[] => Array.isArray(a) && a.every((s) => typeof s === 'string');

// Process 1 — [model modify]~ : (r3 + r8*) -> r9
app.post('/api/caption', async (req, res) => {
  const { brush, brushText, sentences } = req.body ?? {};
  if (!brush || typeof brushText !== 'string' || !isStrings(sentences) || sentences.length === 0) {
    return res.status(400).json({ error: 'expected { brush, brushText, sentences[] }' });
  }
  try {
    res.json({ caption: await modifyCaption(brushText, brush, sentences) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// Process 2 — [model modify]~ : r14* -> r15*
app.post('/api/suggestions', async (req, res) => {
  const { sentences } = req.body ?? {};
  if (!isStrings(sentences) || sentences.length === 0) return res.status(400).json({ error: 'expected { sentences[] }' });
  try {
    res.json({ texts: await modifySuggestions(sentences) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
