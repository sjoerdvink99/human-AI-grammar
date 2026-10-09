import express from 'express';
import path from 'node:path';
import { assignObjectClass, extractObjectBoxes } from './steps.ts';

const app = express();
app.use(express.json({ limit: '15mb' }));

// P1 [model_1 assign]
app.post('/api/assign', async (req, res) => {
  try {
    const { frameWithOutline, plane } = req.body ?? {};
    if (typeof frameWithOutline !== 'string' || !plane?.bbox) {
      return res.status(400).json({ error: 'frameWithOutline and plane are required' });
    }
    res.json(await assignObjectClass({ frameWithOutline, plane }));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// P3 [model_2 extract]
app.post('/api/extract-boxes', async (req, res) => {
  try {
    const { frame, action, gameState } = req.body ?? {};
    if (typeof frame !== 'string' || !action) return res.status(400).json({ error: 'frame and action are required' });
    res.json({ objects: await extractObjectBoxes({ frame, action, gameState: gameState ?? { turn: 0, score: 0 } }) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(process.cwd(), 'dist');
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
