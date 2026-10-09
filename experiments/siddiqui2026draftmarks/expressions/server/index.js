import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, save, emptyDoc } from './store.js';
import { model1Generate, model2Assign } from './models.js';
import {
  READER_ROLES,
  ROLE_INFO,
  ENCODING_LABELS,
  tool1Extract,
  tool2Select,
  tool2AssignEncoding,
  tool2Compose,
  tool2Modify,
} from './tools.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

let doc = load();
const nextId = (prefix, list) => `${prefix}${list.length + 1}`;

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req, res));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message || String(e) });
  }
};

function validOrigins(origins, length) {
  if (!Array.isArray(origins)) return [[length, 'h']];
  return origins.filter((r) => Array.isArray(r) && Number.isInteger(r[0]) && r[0] > 0 && typeof r[1] === 'string');
}

app.get('/api/doc', wrap(() => doc));
app.get('/api/roles', wrap(() => ({ roles: READER_ROLES.map((id) => ({ id, ...ROLE_INFO[id] })), encodings: ENCODING_LABELS })));

// Process 1, human modify: save the edited draft and its provenance.
app.put('/api/doc', wrap((req) => {
  const draft = String(req.body.draft ?? '');
  doc.draft = draft;
  doc.origins = validOrigins(req.body.origins, draft.length);
  save(doc);
  return { ok: true };
}));

// Process 1, human specify -> model_1 generate~.
app.post('/api/generate', wrap(async (req) => {
  const promptText = String(req.body.prompt || '').trim();
  if (!promptText) throw new Error('Prompt is empty');
  const draft = String(req.body.draft ?? doc.draft);
  const text = await model1Generate(draft, promptText);
  const prompt = { id: nextId('P', doc.prompts), text: promptText, createdAt: new Date().toISOString() };
  const output = { id: nextId('O', doc.outputs), promptId: prompt.id, text, createdAt: new Date().toISOString() };
  doc.prompts.push(prompt);
  doc.outputs.push(output);
  save(doc);
  return { prompt, output };
}));

// Process 1, tool_1 extract -> editor_history_1. Publishing invalidates earlier reader views.
app.post('/api/publish', wrap((req) => {
  if (req.body.draft !== undefined) {
    doc.draft = String(req.body.draft);
    doc.origins = validOrigins(req.body.origins, doc.draft.length);
  }
  const history = tool1Extract(doc);
  doc.published = { draft: doc.draft, history, at: new Date().toISOString() };
  doc.schemas = {};
  doc.annotations = [];
  save(doc);
  return doc.published;
}));

function reapplyAnnotations(schema) {
  let s = schema;
  for (const a of doc.annotations) s = tool2Modify(s, a, a.text, a);
  return s;
}

// Process 2: tool_2 select -> model_2 assign -> tool_2 assign -> tool_2 compose (tool_3 translate runs in the browser).
app.post('/api/view', wrap(async (req) => {
  const role = String(req.body.role || '');
  if (!READER_ROLES.includes(role)) throw new Error('Choose a reader role');
  if (!doc.published) throw new Error('Nothing has been published yet. Publish the draft from the Write tab first.');
  const { draft, history } = doc.published;
  const relevantTraces = tool2Select(history, role);
  const feedbackLabels = await model2Assign(draft, role, relevantTraces);
  const encodingLabels = tool2AssignEncoding(relevantTraces.traces, feedbackLabels);
  const schema = reapplyAnnotations(tool2Compose(draft, relevantTraces, encodingLabels));
  doc.schemas[role] = { schema, feedbackLabels, at: new Date().toISOString() };
  save(doc);
  return { role, schema, feedbackLabels, encodingLabels };
}));

app.get('/api/view/:role', wrap((req) => doc.schemas[req.params.role] || null));

// Process 5: tool_2 modify -> process_schema_2.
app.post('/api/annotate', wrap((req) => {
  const role = String(req.body.role || '');
  const entry = doc.schemas[role];
  if (!entry) throw new Error('Open the annotated document for this role first');
  const target = { start: Number(req.body.start), end: Number(req.body.end) };
  const schema = tool2Modify(entry.schema, target, req.body.rationale, { author: ROLE_INFO[role].title });
  const added = schema.annotations[schema.annotations.length - 1];
  doc.annotations.push(added);
  // Every stored role view gets the same rationale so the schemas stay consistent.
  for (const [r, e] of Object.entries(doc.schemas)) {
    e.schema = r === role ? schema : tool2Modify(e.schema, added, added.text, added);
  }
  save(doc);
  return { schema };
}));

app.post('/api/reset', wrap(() => {
  doc = emptyDoc();
  save(doc);
  return doc;
}));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
