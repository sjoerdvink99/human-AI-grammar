import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPassages, suggestPurposes } from './prompts.js';

const app = express();
app.use(express.json({ limit: '25mb' }));

// process 2: [model_1 generate]~
app.post('/api/suggest-purposes', async (req, res) => {
  try {
    const { crops = [], markedText = '', labels = [], context = [], purposes = [] } = req.body ?? {};
    res.json({ suggestions: await suggestPurposes({ crops, markedText, labels, context, purposes }) });
  } catch (e) {
    console.error('[model_1]', e);
    res.status(502).json({ error: (e as Error).message });
  }
});

// process 3: [model_2 generate]~
app.post('/api/find-passages', async (req, res) => {
  try {
    const { fullText, purpose, sourceQuote = '', maxResults } = req.body ?? {};
    if (typeof fullText !== 'string' || typeof purpose !== 'string' || !purpose.trim())
      return res.status(400).json({ error: 'fullText and purpose are required' });
    res.json({ passages: await findPassages({ fullText, purpose, sourceQuote, maxResults }) });
  } catch (e) {
    console.error('[model_2]', e);
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`api on http://localhost:${port}`));
