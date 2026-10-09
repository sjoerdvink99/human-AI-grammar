import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicCatalog } from './catalog.ts';
import { runModel, type EvalInputRow } from './evaluate.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

// model_catalog_1
app.get('/api/catalog', (_req, res) => res.json(publicCatalog()));

// [model evaluate]: model_choice_1 + persona_data_1 + input_mapping_1 -> model_data_1 (one batch)
app.post('/api/evaluate', async (req, res) => {
  const { modelId, rows } = req.body as { modelId: string; rows: EvalInputRow[] };
  if (!modelId || !Array.isArray(rows) || rows.length === 0 || rows.length > 25) {
    return res.status(400).json({ error: 'modelId and 1–25 rows required' });
  }
  try {
    res.json({ rows: await runModel(modelId, rows) });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
