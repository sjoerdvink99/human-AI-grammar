import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CellRelevance, CellSelection, Notebook, Slide, SlideSettings } from '../shared/types';
import { parseIpynb } from '../shared/ipynb';
import { extractCellFeatures } from './tools/features';
import { computeCellRelevance } from './tools/relevance';
import { refreshLinkedSlide } from './tools/refresh';
import { generateSlide } from './pipeline/generate';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '50mb' }));

app.get('/api/sample', (_req, res) => {
  const raw = JSON.parse(readFileSync(join(root, 'samples', 'housing_analysis.ipynb'), 'utf8'));
  res.json(parseIpynb(raw, 'housing_analysis.ipynb'));
});

app.post('/api/notebook/parse', (req, res) => {
  try {
    res.json(parseIpynb(req.body.ipynb, req.body.name ?? 'notebook.ipynb'));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// Process 1: [tool extract] -> cell_features ; [tool match] -> cell_relevance
app.post('/api/analyze', (req, res) => {
  const notebook = req.body.notebook as Notebook;
  const features = extractCellFeatures(notebook.cells);
  const relevance = computeCellRelevance(notebook.cells, features);
  res.json({ features, relevance });
});

// Process 2: streamed as NDJSON pipeline events, final line is the result.
app.post('/api/generate', async (req, res) => {
  const { notebook, relevance, cellSelection, settings } = req.body as {
    notebook: Notebook;
    relevance: CellRelevance;
    cellSelection: CellSelection;
    settings: SlideSettings;
  };
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  const write = (o: unknown) => res.write(JSON.stringify(o) + '\n');
  try {
    const result = await generateSlide(notebook, relevance, cellSelection, settings, (e) => write({ type: 'event', ...e }));
    write({ type: 'result', ...result });
  } catch (e) {
    write({ type: 'error', message: (e as Error).message });
  }
  res.end();
});

// Process 5: [tool modify] slide_2 -> slide_3
app.post('/api/refresh', (req, res) => {
  const { notebook, slide, cellSelection } = req.body as { notebook: Notebook; slide: Slide; cellSelection: CellSelection };
  try {
    res.json(refreshLinkedSlide(notebook, slide, cellSelection));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

const dist = join(root, 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
