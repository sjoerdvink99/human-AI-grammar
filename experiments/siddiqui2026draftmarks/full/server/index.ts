import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { READER_ROLES, type DocumentRecord, type ProcessSchema, type ReaderRole } from '../shared/types.js';
import { deleteDoc, getDoc, listDocs, newDoc, newId, saveDoc } from './store.js';
import { generateAiOutput } from './model1_generate.js';
import { extractHistory } from './tool1_history.js';
import { assignFeedbackLabels } from './model2_feedback.js';
import { assignEncodings, composeSchema, modifySchemaWithRationale, selectRelevantTraces } from './tool2_traces.js';

export const app = express();
app.use(express.json({ limit: '10mb' }));

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown> | unknown) =>
  (req: express.Request, res: express.Response) =>
    Promise.resolve(fn(req, res)).catch((e: Error) => {
      console.error(e);
      res.status(500).json({ error: e.message });
    });

function load(req: express.Request, res: express.Response): DocumentRecord | null {
  const doc = getDoc(String(req.params.id));
  if (!doc) res.status(404).json({ error: 'document not found' });
  return doc;
}

app.get('/api/docs', (_req, res) => {
  res.json(listDocs().map(({ id, title, updatedAt, interactions, history }) => ({ id, title, updatedAt, interactions: interactions.length, words: history?.paragraphs.join(' ').split(/\s+/).filter(Boolean).length ?? 0 })));
});

app.post('/api/docs', (req, res) => {
  const doc = newDoc(String(req.body?.title || 'Untitled document'));
  saveDoc(doc);
  res.json(doc);
});

app.get('/api/docs/:id', (req, res) => {
  const doc = load(req, res);
  if (doc) res.json(doc);
});

app.delete('/api/docs/:id', (req, res) => {
  deleteDoc(String(req.params.id));
  res.json({ ok: true });
});

// Process 1: [human modify] autosave -> [tool_1 extract]
app.put('/api/docs/:id', (req, res) => {
  const doc = load(req, res);
  if (!doc) return;
  if (typeof req.body.title === 'string') doc.title = req.body.title;
  if (req.body.editorState !== undefined) {
    doc.editorState = req.body.editorState;
    doc.plainText = String(req.body.plainText ?? '');
  }
  doc.history = extractHistory(doc);
  saveDoc(doc);
  schemaCache.delete(doc.id);
  res.json({ version: doc.history.version, stats: doc.history.stats });
});

// Process 1: [human specify] prompt_1 -> [model_1 generate]~ -> ai_output_1
app.post(
  '/api/docs/:id/interactions',
  wrap(async (req, res) => {
    const doc = load(req, res);
    if (!doc) return;
    const prompt = String(req.body.prompt ?? '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is empty' });
    const draftText = String(req.body.draftText ?? doc.plainText);
    const contextText = String(req.body.contextText ?? '');
    const text = await generateAiOutput(draftText, prompt, contextText);
    const fresh = getDoc(doc.id)!; // re-read: autosaves may have happened while the model ran
    const it = {
      id: newId(),
      prompt,
      contextText,
      anchorBefore: String(req.body.anchorBefore ?? '').slice(-60),
      createdAt: new Date().toISOString(),
      outputs: [{ id: newId(), text, createdAt: new Date().toISOString(), status: 'pending' as const }],
    };
    fresh.interactions.push(it);
    fresh.history = extractHistory(fresh);
    saveDoc(fresh);
    res.json(it);
  }),
);

// Regeneration: the pending output becomes an earlier generation (superseded)
app.post(
  '/api/docs/:id/interactions/:iid/regenerate',
  wrap(async (req, res) => {
    const doc = load(req, res);
    if (!doc) return;
    const it = doc.interactions.find((i) => i.id === req.params.iid);
    if (!it) return res.status(404).json({ error: 'interaction not found' });
    const prompt = String(req.body.prompt ?? it.prompt).trim();
    const text = await generateAiOutput(String(req.body.draftText ?? doc.plainText), prompt, it.contextText);
    const fresh = getDoc(doc.id)!;
    const fit = fresh.interactions.find((i) => i.id === it.id)!;
    for (const o of fit.outputs) if (o.status === 'pending') o.status = 'superseded';
    fit.outputs.push({ id: newId(), text, createdAt: new Date().toISOString(), status: 'pending' });
    fresh.history = extractHistory(fresh);
    saveDoc(fresh);
    res.json(fit);
  }),
);

// The author inserts or discards a pending output
app.post('/api/docs/:id/interactions/:iid/outputs/:oid', (req, res) => {
  const doc = load(req, res);
  if (!doc) return;
  const it = doc.interactions.find((i) => i.id === req.params.iid);
  const out = it?.outputs.find((o) => o.id === req.params.oid);
  const status = req.body.status;
  if (!it || !out) return res.status(404).json({ error: 'output not found' });
  if (status !== 'inserted' && status !== 'discarded') return res.status(400).json({ error: 'bad status' });
  out.status = status;
  if (status === 'inserted') for (const o of it.outputs) if (o !== out && o.status === 'pending') o.status = 'superseded';
  doc.history = extractHistory(doc);
  saveDoc(doc);
  schemaCache.delete(doc.id);
  res.json(it);
});

// Process 2: reader opens the document with a role
const schemaCache = new Map<string, Map<ReaderRole, ProcessSchema>>();

async function visualize(doc: DocumentRecord, role: ReaderRole): Promise<ProcessSchema> {
  const cached = schemaCache.get(doc.id)?.get(role);
  if (cached) return cached;
  const history = doc.history ?? extractHistory(doc);
  const traces = selectRelevantTraces(history, doc, role); // [tool_2 select]
  const labels = await assignFeedbackLabels(history.paragraphs.join('\n'), role, traces, doc.labelCache); // [model_2 assign]
  const marks = assignEncodings(traces, role); // [tool_2 assign]
  const schema = composeSchema(doc, history, role, traces, marks, labels); // [tool_2 compose]
  saveDoc(doc); // persists label cache
  if (!schemaCache.has(doc.id)) schemaCache.set(doc.id, new Map());
  schemaCache.get(doc.id)!.set(role, schema);
  return schema;
}

app.post(
  '/api/docs/:id/visualize',
  wrap(async (req, res) => {
    const doc = load(req, res);
    if (!doc) return;
    const role = req.body.role as ReaderRole;
    if (!READER_ROLES.includes(role)) return res.status(400).json({ error: 'unknown reader role' });
    res.json(await visualize(doc, role));
  }),
);

// Process 5: writer attaches a rationale to the interaction behind a mark -> [tool_2 modify]
app.post(
  '/api/docs/:id/rationale',
  wrap(async (req, res) => {
    const doc = load(req, res);
    if (!doc) return;
    const role = req.body.role as ReaderRole;
    const traceId = String(req.body.traceId);
    const text = String(req.body.text ?? '');
    const it = doc.interactions.find((i) => i.id === traceId);
    if (!it || !READER_ROLES.includes(role)) return res.status(400).json({ error: 'bad annotation target' });
    it.rationale = text.trim() ? { text: text.trim(), updatedAt: new Date().toISOString() } : undefined;
    saveDoc(doc);
    const current = await visualize(doc, role);
    const next = modifySchemaWithRationale(current, traceId, text);
    // keep other roles' cached schemas consistent with the stored rationale
    for (const [r, s] of schemaCache.get(doc.id) ?? []) {
      if (s.traces[traceId]) schemaCache.get(doc.id)!.set(r, r === role ? next : modifySchemaWithRationale(s, traceId, text));
    }
    res.json(next);
  }),
);

const dist = join(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

if (process.env.NODE_ENV !== 'test') {
  const port = Number(process.env.PORT ?? 3001);
  app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
}
