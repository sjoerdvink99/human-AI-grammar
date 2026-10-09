import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { Board, ConceptMap, Document, Highlight } from '../shared/types.js';
import { loadCorpus, saveCorpus } from './corpus.js';
import { extractBoardDocs, openDocument, selectEvidence } from './corpusTool.js';
import { model3_generate } from './models.js';
import { explore, tool5_composeLabels } from './pipeline.js';

const corpus = loadCorpus();
const app = express();
app.use(express.json({ limit: '2mb' }));

app.get('/api/documents', (_req, res) => res.json(corpus.list()));

// Process 6: [tool_6 execute] r20 → r1_2
app.get('/api/documents/:id', (req, res) => {
  const doc = openDocument(corpus, req.params.id);
  if (!doc) return res.status(404).json({ error: 'not found' });
  res.json(doc);
});

app.post('/api/documents', (req, res) => {
  const { title, text } = req.body as Partial<Document>;
  if (!title?.trim() || !text?.trim() || text.trim().length < 40) return res.status(400).json({ error: 'title and text (≥ 40 chars) required' });
  const id = `user${Date.now().toString(36)}`;
  const doc = { id, title: title.trim(), text: text.replace(/\s+/g, ' ').trim() };
  corpus.add(doc);
  saveCorpus(corpus);
  res.json(doc);
});

// Process 2: r3 → … → r13_2, streamed as NDJSON so each representation appears as it is produced.
app.post('/api/explore', async (req, res) => {
  const focus = (req.body?.focus ?? []) as Highlight[];
  if (!Array.isArray(focus) || focus.length === 0) return res.status(400).json({ error: 'select at least one highlight' });
  res.setHeader('Content-Type', 'application/x-ndjson');
  const send = (o: unknown) => res.write(JSON.stringify(o) + '\n');
  try {
    const trace = await explore(corpus, focus, (stage, data) => send({ stage, data }));
    send({ stage: 'done', data: trace });
  } catch (e) {
    send({ stage: 'error', data: (e as Error).message });
  }
  res.end();
});

// Regenerate r14 for an existing r13_1 ([model_3 generate]~ is generative; the user may ask again).
app.post('/api/labels', async (req, res) => {
  const graph = req.body?.graph as ConceptMap;
  try {
    const labels = await model3_generate(graph);
    res.json({ r14_labels: labels, r13_2_conceptMap: tool5_composeLabels(graph, labels) });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

// Process 3: [tool_6 select] r15 → r16
app.get('/api/evidence', (req, res) => res.json(selectEvidence(corpus, String(req.query.label ?? ''))));

// Processes 4 and 5: [tool_6 extract] r17 → r19
app.post('/api/board-docs', (req, res) => {
  const board = req.body?.board as Board;
  if (!board?.nodes) return res.status(400).json({ error: 'board required' });
  res.json(extractBoardDocs(corpus, board));
});

const dist = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
