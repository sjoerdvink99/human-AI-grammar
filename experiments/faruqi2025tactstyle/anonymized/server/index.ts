import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { generateHeightmap, trainModel } from './operations';

const app = express();
app.use(express.json({ limit: '50mb' }));

// process 1: [model train]
app.post('/api/train', async (req, res) => {
  try {
    res.json(await trainModel(req.body));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// process 2 & 3: [model generate]~
app.post('/api/generate', async (req, res) => {
  try {
    res.json(await generateHeightmap(req.body));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

const dist = join(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
