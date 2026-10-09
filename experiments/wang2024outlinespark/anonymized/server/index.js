import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getState, save, reset, commitSchema, UPLOAD_DIR } from './store.js';
import {
  newId, composeOverviewMap, applySchemaEdit, chartEditToSchemaEdit, buildCodingTasks, composeCharts, composeReport,
} from './tools.js';
import { extractDocument, proposeCandidates, shortlistCandidates, matchTasks, explainAssignments, describeSelection } from './ops.js';
import { mapLimit } from './model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));

const upload = multer({ dest: UPLOAD_DIR, limits: { fileSize: 15 * 1024 * 1024 } });
const IMG = /\.(png|jpe?g|gif|webp|svg)$/i;
const TXT = /\.(txt|md|markdown)$/i;

// One mutating model operation at a time.
let busy = null;
const route = (label, fn) => async (req, res) => {
  if (busy && label) return res.status(409).json({ error: `Busy: ${busy}` });
  if (label) busy = label;
  try { res.json(await fn(req, res)); }
  catch (e) { console.error(label, e); res.status(400).json({ error: e.message }); }
  finally { if (label) busy = null; }
};
const S = () => getState();

app.get('/api/state', (req, res) => res.json({ ...S(), busy }));

/* ---------- r1 documents ---------- */
function addDocsFromFiles(files) {
  const st = S();
  const groups = new Map(); // basename → {text, images}
  for (const f of files) {
    const base = f.originalname.replace(/\.[^.]+$/, '');
    if (IMG.test(f.originalname)) continue; // attached below
    if (TXT.test(f.originalname)) {
      const g = groups.get(base) || { title: base, text: '', images: [] };
      g.text += fs.readFileSync(f.path, 'utf8');
      groups.set(base, g);
    }
    fs.rmSync(f.path, { force: true });
  }
  // images attach to a text document with the same base name, or a "-figN" suffix of it
  for (const f of files.filter((f) => IMG.test(f.originalname))) {
    const base = f.originalname.replace(/\.[^.]+$/, '');
    const owner = groups.get(base) || groups.get(base.replace(/[-_](fig|img|image)\d*$/i, ''));
    const ext = path.extname(f.originalname).toLowerCase();
    fs.renameSync(f.path, f.path + ext);
    const img = { file: path.basename(f.path) + ext, name: f.originalname };
    if (owner) owner.images.push(img);
    else groups.set(base, { title: base, text: '', images: [img] });
  }
  for (const g of groups.values()) {
    st.documents.push({ id: newId('doc'), title: g.title.replace(/[-_]+/g, ' '), text: g.text.trim(), images: g.images });
  }
}

app.post('/api/documents', upload.array('files', 200), route(null, (req) => {
  addDocsFromFiles(req.files || []);
  save(); return S();
}));

app.post('/api/documents/text', route(null, (req) => {
  const { title, text } = req.body;
  if (!String(title || '').trim() || !String(text || '').trim()) throw new Error('title and text required');
  S().documents.push({ id: newId('doc'), title: title.trim(), text: text.trim(), images: [] });
  save(); return S();
}));

app.post('/api/samples', route(null, () => {
  const dir = path.join(ROOT, 'samples');
  const files = fs.readdirSync(dir).filter((f) => TXT.test(f) || IMG.test(f)).map((name) => {
    const tmp = path.join(UPLOAD_DIR, newId('up'));
    fs.copyFileSync(path.join(dir, name), tmp);
    return { originalname: name, path: tmp };
  });
  addDocsFromFiles(files);
  save(); return S();
}));

app.delete('/api/documents/:id', route(null, (req) => {
  const st = S();
  st.documents = st.documents.filter((d) => d.id !== req.params.id);
  delete st.extracts[req.params.id];
  st.assignments = st.assignments.filter((a) => a.docId !== req.params.id);
  st.overviewMap = Object.keys(st.extracts).length ? composeOverviewMap(st.documents, st.extracts) : null;
  st.charts = composeCharts(st.schema.nodes, st.assignments);
  save(); return S();
}));

app.post('/api/reset', route(null, () => { reset(); return S(); }));

/* ---------- P1: [model extract]~ r1 → r2, [tool compose] → r3 ---------- */
app.post('/api/p1/extract', route('Extracting documents', async (req) => {
  const st = S();
  const todo = st.documents.filter((d) => req.body.force || !st.extracts[d.id]);
  const errors = [];
  await mapLimit(todo, 3, async (doc) => {
    try { st.extracts[doc.id] = await extractDocument(doc); save(); }
    catch (e) { errors.push(`${doc.title}: ${e.message}`); }
  });
  st.overviewMap = composeOverviewMap(st.documents, st.extracts);
  save();
  return { ...S(), errors };
}));

/* ---------- P2 / P6: [human specify|modify] r4, P6 [tool modify] → r14 ---------- */
function commitEdit(edit) {
  const st = S();
  const { nodes, assignments, node } = applySchemaEdit(st.schema.nodes, edit, st.assignments);
  commitSchema(nodes);
  if (assignments !== st.assignments) { st.assignments = assignments; st.assignmentsVersion++; }
  st.charts = composeCharts(st.schema.nodes, st.assignments); // P6 [tool modify] r14
  st.chartsVersion++;
  save();
  return node;
}

app.post('/api/schema/edit', route(null, (req) => { commitEdit(req.body.edit); return S(); }));

/* ---------- P3: schema suggestions loop ---------- */
app.post('/api/p3/candidates', route('Proposing schema candidates', async () => {
  const st = S();
  if (!st.documents.length) throw new Error('add documents first');
  st.candidates = await proposeCandidates(st.documents, st.schema.nodes); // r5
  st.shortlist = [];
  save(); return S();
}));

app.post('/api/p3/shortlist', route('Selecting candidates', async (req) => {
  const st = S();
  const c = req.body.criteria || {};
  st.criteria = { // r6
    focus: String(c.focus || ''),
    kind: ['dimension', 'category', 'any'].includes(c.kind) ? c.kind : 'any',
    targetId: c.targetId || 'any',
    max: Math.max(1, Math.min(10, Number(c.max) || 5)),
  };
  st.shortlist = await shortlistCandidates(st.candidates, st.criteria, st.schema.nodes); // r7
  save(); return S();
}));

app.post('/api/p3/accept', route(null, (req) => {
  const st = S();
  const pick = st.shortlist.find((s) => s.candidateId === req.body.candidateId); // r8
  if (!pick) throw new Error('not in the shortlist');
  commitEdit({ op: 'add', parentId: pick.parentId, label: pick.text, description: '' }); // [tool modify] r4
  // loop back to (r1 + r4): suggestions are consumed
  st.candidates = []; st.shortlist = []; st.criteria = null;
  save(); return S();
}));

/* ---------- P4: coding ---------- */
app.post('/api/p4/code', route('Coding documents', async (req) => {
  const st = S();
  const request = { dimensionIds: req.body.dimensionIds || [], docIds: req.body.docIds || [] }; // r9
  st.codingRequest = request;
  const tasks = buildCodingTasks(request, st.documents, st.schema.nodes); // r10
  st.tasks = tasks;
  save();
  const matched = await matchTasks(st.documents, tasks); // r11 + r12
  const newAssignments = matched.map((m) => m.assignment);
  const ids = new Set(newAssignments.map((a) => a.taskId));
  st.assignments = [...st.assignments.filter((a) => !ids.has(a.taskId)), ...newAssignments];
  matched.forEach((m) => (st.confidences[m.assignment.taskId] = m.confidence));
  st.assignmentsVersion++;
  save();
  Object.assign(st.rationales, await explainAssignments(st.documents, newAssignments, st.confidences, st.schema.nodes)); // r13_1
  st.charts = composeCharts(st.schema.nodes, st.assignments); // r14_1
  st.chartsVersion++;
  save(); return S();
}));

/* ---------- P5: [human modify] r11 → r11_2, [model translate]~ → r13_2, [tool modify] → r14_2 ---------- */
app.post('/api/p5/assignments', route('Re-explaining edited assignments', async (req) => {
  const st = S();
  const changed = [];
  for (const ch of req.body.changes || []) {
    const a = st.assignments.find((x) => x.taskId === ch.taskId);
    if (!a) continue;
    const doc = st.documents.find((d) => d.id === a.docId);
    const validCats = st.schema.nodes.filter((n) => n.parentId === a.dimensionId).map((n) => n.id);
    if (ch.categoryId !== undefined) a.categoryId = validCats.includes(ch.categoryId) ? ch.categoryId : null;
    if (ch.evidence !== undefined) {
      const q = String(ch.evidence).trim();
      const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ');
      a.evidence = q; a.evidenceVerified = !!q && norm(doc.text).includes(norm(q));
    }
    a.modified = true;
    delete st.confidences[a.taskId]; // confidence was the model's; the analyst has overridden it
    changed.push(a);
  }
  if (!changed.length) throw new Error('no changes');
  st.assignmentsVersion++;
  save();
  Object.assign(st.rationales, await explainAssignments(st.documents, changed, st.confidences, st.schema.nodes)); // r13_2
  st.charts = composeCharts(st.schema.nodes, st.assignments); // r14_2
  st.chartsVersion++;
  save(); return S();
}));

/* ---------- P7: [human modify] r14 → r14_4, [tool modify] → r4_3 ---------- */
app.post('/api/charts/edit', route(null, (req) => { commitEdit(chartEditToSchemaEdit(req.body.edit)); return S(); }));

/* ---------- P8: [human select] r3 → r15, [model translate]~ → r13_3, [tool compose] → r16 + r17 ---------- */
app.post('/api/p8/report', route('Writing report', async (req) => {
  const st = S();
  const selection = (req.body.docIds || []).filter((id) => st.documents.some((d) => d.id === id)).map((docId) => ({ docId })); // r15
  if (!selection.length) throw new Error('select documents on the map first');
  const docTexts = await describeSelection(st.documents, selection); // r13_3
  const { text, figureSvg } = composeReport({ // r16 + r17
    selection, docTexts, documents: st.documents, extracts: st.extracts, schemaNodes: st.schema.nodes,
    assignments: st.assignments, overviewMap: st.overviewMap,
  });
  st.report = { selection, docTexts, text, figureSvg, createdAt: new Date().toISOString() };
  st.reports.push(st.report);
  if (st.reports.length > 10) st.reports.shift();
  save(); return S();
}));

const PORT = Number(process.env.PORT || 3000);
const server = app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
server.requestTimeout = 0;
server.headersTimeout = 0;
