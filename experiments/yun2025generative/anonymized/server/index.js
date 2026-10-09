import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { state, setDocuments } from './state.js';
import { p1_summarize, p2_ask, p3_buildMap, p4_themeMap, p5_askMap } from './processes/documents.js';
import { p6_search, p7_autoLabel, p8_themeLabel } from './processes/literature.js';
import { embeddingProvider } from './model2.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(root, 'public')));

const route = (fn) => async (req, res) => {
  const t0 = Date.now();
  try {
    const result = await fn(req.body || {}, req);
    res.json({ ok: true, ms: Date.now() - t0, result });
  } catch (e) {
    console.error(`[${req.path}]`, e);
    res.status(400).json({ ok: false, error: e.message });
  }
};

app.get('/api/state', (_req, res) => res.json({ ...state, embedding: embeddingProvider() }));
app.get('/api/sample', (_req, res) => res.json(JSON.parse(fs.readFileSync(path.join(root, 'data/sample-corpus.json'), 'utf8'))));

// r1* is loaded by the user (paste / upload / sample)
app.post('/api/documents', route(({ documents }) => setDocuments(documents || [])));
// Documents mode
app.post('/api/p1/summarize', route(() => p1_summarize()));
app.post('/api/p2/ask', route(({ question }) => p2_ask(question)));
app.post('/api/p3/map', route(({ k }) => p3_buildMap(k)));
app.post('/api/p4/theme-map', route(({ selection, themes }) => p4_themeMap(selection, themes)));
app.post('/api/p5/ask-map', route(({ version, question }) => p5_askMap(version, question)));
// Literature mode
app.post('/api/p6/search', route(({ query, max }) => p6_search(query, max)));
app.post('/api/p7/auto-label', route(({ k }) => p7_autoLabel(k)));
app.post('/api/p8/theme-label', route(({ themes, k }) => p8_themeLabel(themes, k)));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
