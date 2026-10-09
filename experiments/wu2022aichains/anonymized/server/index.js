import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS, MOVES, GENRES } from './steps.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(here, '..', 'public')));

app.get('/api/config', (_req, res) => res.json({ moves: MOVES, genres: GENRES, provider: process.env.LLM_PROVIDER || 'claude-cli' }));

// Every model transformation is exposed as POST /api/step/<functionName>
app.post('/api/step/:name', async (req, res) => {
  const fn = STEPS[req.params.name];
  if (!fn) return res.status(404).json({ error: 'Unknown step' });
  const t0 = Date.now();
  try {
    const result = await fn(req.body || {});
    console.log(`[step] ${req.params.name} ok in ${Date.now() - t0}ms`);
    res.json({ result });
  } catch (e) {
    console.error(`[step] ${req.params.name} failed:`, e.message);
    res.status(/^Invalid input/.test(e.message) ? 400 : 502).json({ error: e.message });
  }
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
