import express from 'express';
import { resolve } from 'node:path';
import { assignStyle, extractTargets } from './model';

const app = express();
app.use(express.json({ limit: '25mb' }));

// [model_1 assign]
app.post('/api/assign-style', async (req, res) => {
  try { res.json(await assignStyle(req.body)); }
  catch (e: any) { console.error(e); res.status(502).json({ error: e.message }); }
});

// [model_2 extract]
app.post('/api/extract-targets', async (req, res) => {
  try { res.json(await extractTargets(req.body)); }
  catch (e: any) { console.error(e); res.status(502).json({ error: e.message }); }
});

if (process.env.NODE_ENV === 'production') {
  const dist = resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
