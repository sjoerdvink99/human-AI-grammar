import express from 'express';
import path from 'node:path';
import * as P from './pipeline.js';
import { session, save, reset, publicState } from './state.js';
import { composeReport } from './report.js';
import { IMAGE_MODELS } from './models.js';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.resolve('public')));
app.use('/vendor/d3', express.static(path.resolve('node_modules/d3/dist')));

const h = fn => (req, res) => {
  try {
    const out = fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    res.status(e.status ?? 400).json({ error: e.message });
  }
};
const job = j => ({ job: { id: j.id, kind: j.kind, status: j.status, progress: j.progress } });

app.get('/api/config', h(() => ({ imageModels: IMAGE_MODELS })));
app.get('/api/state', h(() => ({ ...publicState(), running: P.runningJob()?.id ?? null })));
app.get('/api/jobs/:id', h(req => {
  const j = P.getJob(req.params.id);
  if (!j) throw Object.assign(new Error('job not found'), { status: 404 });
  return j;
}));
app.get('/api/images/:id.svg', (req, res) => {
  const img = session.images.find(i => i.id === req.params.id);
  if (!img) return res.status(404).end();
  res.type('image/svg+xml').set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'").send(img.svg);
});
app.post('/api/reset', h(() => { if (P.runningJob()) throw Object.assign(new Error('a job is running'), { status: 409 }); reset(); return { ok: true }; }));

// process 1
app.post('/api/generate', h(req => job(P.runGenerate(req.body))));
// process 2
app.post('/api/criteria', h(req => { const r = P.runAddCriterion(req.body); return { node: r.node, ...(r.job ? job(r.job) : {}) }; }));
// process 3
app.post('/api/guidance/topics', h(() => job(P.runTopics())));
app.post('/api/guidance/suggestions', h(req => job(P.runSuggestCriteria(req.body))));
// process 4
app.post('/api/guidance/suggestions/:id/apply', h(req => job(P.runApplySuggestion(req.params.id))));
// process 5
app.post('/api/prompt-suggestions', h(req => job(P.runPromptSuggestions(req.body))));
app.post('/api/prompts', h(req => job(P.runPromptVariation(req.body))));
// process 6
app.patch('/api/nodes/:id', h(req => P.modifyNode(req.params.id, req.body)));
app.post('/api/nodes/:id/relabel', h(req => job(P.runRelabel(req.params.id, req.body))));
// process 7
app.put('/api/labels', h(req => P.correctLabel(req.body)));
// process 8
app.post('/api/bookmarks', h(req => P.addBookmark(req.body)));
app.patch('/api/bookmarks/:id', h(req => {
  const b = session.bookmarks.find(x => x.id === req.params.id);
  if (!b) throw Object.assign(new Error('bookmark not found'), { status: 404 });
  b.comment = String(req.body.comment ?? '');
  save();
  return b;
}));
app.delete('/api/bookmarks/:id', h(req => { session.bookmarks = session.bookmarks.filter(b => b.id !== req.params.id); save(); return { ok: true }; }));
app.put('/api/notes', h(req => { session.notes = String(req.body.notes ?? ''); save(); return { ok: true }; }));
app.post('/api/notes/complete', h(() => job(P.runCompleteNotes())));
app.post('/api/notes/completion', h(req => {
  // [human select] accept (append to notes_1 → notes_2) or dismiss the completion
  if (req.body.accept && session.noteCompletion) {
    const sep = session.notes && !/\s$/.test(session.notes) ? ' ' : '';
    session.notes = session.notes + sep + session.noteCompletion;
  }
  session.noteCompletion = '';
  save();
  return { notes: session.notes };
}));
app.get('/api/report', (req, res) => {
  res.type('text/html').set('Content-Disposition', 'attachment; filename="audit-report.html"').send(composeReport());
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X audit tool on http://localhost:${port}`));
