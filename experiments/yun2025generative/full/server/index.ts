import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { getDB, getSpace, newId, now, save } from './store.ts';
import { embeddingProvider, warmUpEmbeddings } from './embed.ts';
import { addPages, summarizePage } from './processes/p1_summarize.ts';
import { askQuestion } from './processes/p2_qa.ts';
import { startAutoInsights } from './processes/p3_insights.ts';
import { startGuidedInsights } from './processes/p4_guided_insights.ts';
import { askFollowup } from './processes/p5_followup.ts';
import { startImport } from './processes/p6_import_reviews.ts';
import { startPainPoints } from './processes/p7_p8_pain_points.ts';
import { SAMPLE_DOCS } from './sample.ts';
import type { InsightsWidget, Space } from './types.ts';

const app = express();
app.use(express.json({ limit: '25mb' }));

type H = (req: express.Request, res: express.Response) => unknown;
const wrap = (h: H) => async (req: express.Request, res: express.Response) => {
  try {
    const out = await h(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    const err = e as Error & { status?: number };
    res.status(err.status ?? 500).json({ error: err.message });
  }
};
const p = (req: express.Request, k: string) => String(req.params[k]);

/** Strip vectors before sending a space to the browser. */
function publicSpace(s: Space) {
  return { ...s, pages: s.pages.map((pg) => ({ ...pg, chunks: pg.chunks.map(({ vector, ...c }) => ({ ...c, indexed: !!vector })) })) };
}

function insightsWidget(s: Space, id: string): InsightsWidget {
  const w = s.widgets.find((x) => x.id === id);
  if (!w || w.kind !== 'insights') throw Object.assign(new Error('insights widget not found'), { status: 404 });
  return w;
}

app.get('/api/status', wrap(() => ({ embeddingProvider })));

app.get('/api/spaces', wrap(() => getDB().spaces.map((s) => ({ id: s.id, name: s.name, pages: s.pages.length }))));
app.post('/api/spaces', wrap((req) => {
  const s: Space = { id: newId('sp_'), name: String(req.body.name || 'New space'), createdAt: now(), pages: [], chat: [], reviewSets: [], widgets: [] };
  getDB().spaces.push(s);
  save();
  return publicSpace(s);
}));
app.get('/api/spaces/:id', wrap((req) => publicSpace(getSpace(p(req, 'id')))));
app.patch('/api/spaces/:id', wrap((req) => { const s = getSpace(p(req, 'id')); if (req.body.name) s.name = String(req.body.name); save(); }));
app.delete('/api/spaces/:id', wrap((req) => { const db = getDB(); db.spaces = db.spaces.filter((s) => s.id !== p(req, 'id')); save(); }));

// Process 1 — adding pages triggers summarization
app.post('/api/spaces/:id/pages', wrap((req) => {
  const docs = (req.body.docs ?? []) as { title: string; text: string }[];
  return addPages(getSpace(p(req, 'id')), docs).map((x) => x.id);
}));
app.post('/api/spaces/:id/sample', wrap((req) => addPages(getSpace(p(req, 'id')), SAMPLE_DOCS).map((x) => x.id)));
app.post('/api/spaces/:id/pages/:pid/summarize', wrap((req) => {
  const page = getSpace(p(req, 'id')).pages.find((x) => x.id === p(req, 'pid'));
  if (!page) throw Object.assign(new Error('page not found'), { status: 404 });
  void summarizePage(page);
}));
app.delete('/api/spaces/:id/pages/:pid', wrap((req) => { const s = getSpace(p(req, 'id')); s.pages = s.pages.filter((x) => x.id !== p(req, 'pid')); save(); }));

// Process 2 — conversational Q&A
app.post('/api/spaces/:id/chat', wrap((req) => {
  const q = String(req.body.question ?? '').trim();
  if (!q) throw Object.assign(new Error('Empty question'), { status: 400 });
  return askQuestion(getSpace(p(req, 'id')), q);
}));
app.delete('/api/spaces/:id/chat', wrap((req) => { getSpace(p(req, 'id')).chat = []; save(); }));

// Processes 3 & 4 — insights whiteboards
app.post('/api/spaces/:id/insights/auto', wrap((req) => startAutoInsights(getSpace(p(req, 'id')))));
app.post('/api/spaces/:id/insights/guided', wrap((req) =>
  startGuidedInsights(getSpace(p(req, 'id')), req.body.selectedPageIds ?? [], req.body.focusAreas ?? [])));

// Process 5 — follow-up Q&A on a whiteboard
app.post('/api/spaces/:id/widgets/:wid/followups', wrap((req) => {
  const q = String(req.body.question ?? '').trim();
  if (!q) throw Object.assign(new Error('Empty question'), { status: 400 });
  return askFollowup(insightsWidget(getSpace(p(req, 'id')), p(req, 'wid')), q);
}));
// Whiteboard interaction: persist dragged note positions
app.patch('/api/spaces/:id/widgets/:wid/notes', wrap((req) => {
  const w = insightsWidget(getSpace(p(req, 'id')), p(req, 'wid'));
  for (const n of (req.body.notes ?? []) as { id: string; x: number; y: number }[]) {
    const note = w.stickyNotes.find((x) => x.id === n.id);
    if (note) { note.x = n.x; note.y = n.y; }
  }
  for (const g of (req.body.groups ?? []) as { theme: string; x: number; y: number }[]) {
    const grp = w.groups.find((x) => x.theme === g.theme);
    if (grp) { grp.x = g.x; grp.y = g.y; }
  }
  save();
}));

// Regenerate a widget with the same inputs (creates a new widget for comparison)
app.post('/api/spaces/:id/widgets/:wid/rerun', wrap((req) => {
  const s = getSpace(p(req, 'id'));
  const w = s.widgets.find((x) => x.id === p(req, 'wid'));
  if (!w) throw Object.assign(new Error('widget not found'), { status: 404 });
  if (w.kind === 'insights') return w.mode === 'auto' ? startAutoInsights(s) : startGuidedInsights(s, w.selectedPageIds, w.focusAreas);
  return startPainPoints(s, w.reviewSetId, w.targetCategories);
}));
app.delete('/api/spaces/:id/widgets/:wid', wrap((req) => { const s = getSpace(p(req, 'id')); s.widgets = s.widgets.filter((x) => x.id !== p(req, 'wid')); save(); }));

// Process 6 — import app reviews
app.post('/api/spaces/:id/reviews', wrap((req) => startImport(getSpace(p(req, 'id')), req.body)));
app.delete('/api/spaces/:id/reviews/:rid', wrap((req) => { const s = getSpace(p(req, 'id')); s.reviewSets = s.reviewSets.filter((x) => x.id !== p(req, 'rid')); save(); }));

// Processes 7 & 8 — pain point trackers (guided when categories are given)
app.post('/api/spaces/:id/painpoints', wrap((req) =>
  startPainPoints(getSpace(p(req, 'id')), String(req.body.reviewSetId), req.body.targetCategories ?? [])));

// Production: serve the built frontend
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => {
  console.log(`System X server on http://localhost:${PORT}`);
  warmUpEmbeddings();
});
