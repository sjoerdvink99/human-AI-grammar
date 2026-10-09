import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectLayoutAction } from './agent.ts';
import { normalizeScript } from '../src/shared/script.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

/** [model select]: one layout_action per request; the client runs the action loop. */
app.post('/api/agent/select-action', async (req, res) => {
  try {
    const { script, reference, user, step, limit } = req.body ?? {};
    if (!script || !reference || !user) return res.status(400).json({ error: 'script, reference and user are required' });
    const action = await selectLayoutAction({
      script: normalizeScript(script),
      reference,
      user,
      step: Number(step) || 1,
      limit: Number(limit) || 15,
    });
    res.json({ action });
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

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`Storyline server on http://localhost:${port}`));
