import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateVariants } from './generate.ts';
import { runPrograms } from './execute.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));

app.post('/api/generate', async (req, res) => {
  try {
    const { seed, request } = req.body;
    res.json(await generateVariants(String(seed ?? ''), request));
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

app.post('/api/execute', (req, res) => {
  try {
    const { programs, examples } = req.body;
    if (!Array.isArray(programs)) throw new Error('programs must be an array');
    res.json({ runs: runPrograms(programs, Array.isArray(examples) ? examples : []) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
