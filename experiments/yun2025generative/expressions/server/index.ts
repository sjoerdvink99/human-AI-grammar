import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import type { PlacedNote } from '../shared/types.ts';
import { getJob, startJob } from './lib/jobs.ts';
import { deletePage, htmlToText, listPages, upsertPage } from './space/store.ts';
import { listSummaries, summarizePages } from './space/summaries.ts';
import { answerQuestion, listQA } from './space/qa.ts';
import { generateInsights } from './space/insights.ts';
import { generateFocusedBoard } from './space/focus.ts';
import { answerFollowup } from './space/followup.ts';
import { deleteBoard, getBoard, listBoards, saveBoard } from './space/board.ts';
import { deleteDataset, fetchReviews, getDataset, importReviews, listDatasets } from './reviews/fetch.ts';
import { discoverPainPoints, focusedPainPoints, getAnalysis, listAnalyses, toCsv } from './reviews/pipeline.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = fn(req, res);
    if (r instanceof Promise) r.catch(next);
  } catch (e) {
    next(e);
  }
};
const SAMPLES = path.resolve('samples');

// ---------- jobs ----------
app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// ---------- Space: pages (space_pages) ----------
app.get('/api/space/pages', (_req, res) => res.json({ pages: listPages(), summaries: listSummaries() }));
app.post('/api/space/pages', wrap((req, res) => res.json(upsertPage(req.body))));
app.delete('/api/space/pages/:id', (req, res) => {
  deletePage(req.params.id);
  res.json({ ok: true });
});
app.post(
  '/api/space/upload',
  upload.array('files'),
  wrap((req, res) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    const pages = files.map((f) => {
      const raw = f.buffer.toString('utf8');
      const body = /\.html?$/i.test(f.originalname) ? htmlToText(raw) : raw;
      const title = body.match(/^#\s+(.+)$/m)?.[1] ?? f.originalname.replace(/\.[^.]+$/, '');
      return upsertPage({ title, body });
    });
    res.json(pages);
  }),
);
app.post(
  '/api/space/sample',
  wrap((_req, res) => {
    const dir = path.join(SAMPLES, 'space');
    const existing = new Set(listPages().map((p) => p.title));
    const pages = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => {
        const body = fs.readFileSync(path.join(dir, f), 'utf8');
        const title = body.match(/^#\s+(.+)$/m)?.[1] ?? f;
        return { title, body };
      })
      .filter((p) => !existing.has(p.title))
      .map(upsertPage);
    res.json(pages);
  }),
);

// Process 1
app.post('/api/space/summaries', (req, res) => res.json(startJob('summaries', (log) => summarizePages(req.body ?? {}, log))));
// Process 2
app.get('/api/space/qa', (_req, res) => res.json(listQA()));
app.post('/api/space/ask', (req, res) => res.json(startJob('ask', (log) => answerQuestion(String(req.body?.question ?? ''), log))));
// Process 3
app.post('/api/space/insights', (req, res) => res.json(startJob('insights', (log) => generateInsights(req.body ?? {}, log))));
// Process 4
app.post('/api/space/focused', (req, res) =>
  res.json(
    startJob('focused', (log) =>
      generateFocusedBoard({ selectedPageIds: req.body?.selectedPageIds ?? [], focusAreas: req.body?.focusAreas ?? [] }, log),
    ),
  ),
);
// Whiteboards
app.get('/api/space/boards', (_req, res) => res.json(listBoards()));
app.put('/api/space/boards/:id/notes', (req, res) => {
  const b = getBoard(req.params.id);
  if (!b) return res.status(404).json({ error: 'Board not found' });
  const pos = new Map((req.body.notes as Pick<PlacedNote, 'id' | 'x' | 'y'>[]).map((n) => [n.id, n]));
  b.notes = b.notes.map((n) => (pos.has(n.id) ? { ...n, x: Number(pos.get(n.id)!.x), y: Number(pos.get(n.id)!.y) } : n));
  b.width = Math.max(b.width, ...b.notes.map((n) => n.x + 220));
  b.height = Math.max(b.height, ...b.notes.map((n) => n.y + 170));
  saveBoard(b);
  res.json(b);
});
app.delete('/api/space/boards/:id', (req, res) => {
  deleteBoard(req.params.id);
  res.json({ ok: true });
});
// Process 5
app.post('/api/space/boards/:id/followups', (req, res) =>
  res.json(startJob('followup', () => answerFollowup(req.params.id, String(req.body?.question ?? '')))),
);

// ---------- Reviews ----------
app.get('/api/reviews/datasets', (_req, res) =>
  res.json(listDatasets().map(({ reviews, ...d }) => ({ ...d, count: reviews.length }))),
);
app.get('/api/reviews/datasets/:id', (req, res) => {
  const d = getDataset(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dataset not found' });
  res.json(d);
});
app.delete('/api/reviews/datasets/:id', (req, res) => {
  deleteDataset(req.params.id);
  res.json({ ok: true });
});
// Process 6
app.post('/api/reviews/fetch', (req, res) =>
  res.json(
    startJob('fetch', (log) =>
      fetchReviews({ query: String(req.body?.query ?? ''), country: String(req.body?.country ?? 'us'), pages: Number(req.body?.pages ?? 5) }, log),
    ),
  ),
);
app.post(
  '/api/reviews/upload',
  upload.single('file'),
  wrap((req, res) => {
    if (!req.file) throw new Error('No file uploaded');
    const ds = importReviews(req.file.originalname.replace(/\.[^.]+$/, ''), req.file.originalname, req.file.buffer.toString('utf8'));
    res.json({ ...ds, reviews: undefined, count: ds.reviews.length });
  }),
);
app.post(
  '/api/reviews/sample',
  wrap((_req, res) => {
    const ds = importReviews('Sample: TaskFlow (fictional app)', 'reviews.csv', fs.readFileSync(path.join(SAMPLES, 'reviews.csv'), 'utf8'), 'sample');
    res.json({ ...ds, reviews: undefined, count: ds.reviews.length });
  }),
);
// Process 7
app.post('/api/reviews/discover', (req, res) =>
  res.json(startJob('discover', (log) => discoverPainPoints({ datasetId: String(req.body?.datasetId), k: Number(req.body?.k ?? 8) }, log))),
);
// Process 8
app.post('/api/reviews/focused', (req, res) =>
  res.json(
    startJob('focused-reviews', (log) =>
      focusedPainPoints({ datasetId: String(req.body?.datasetId), targetCategories: req.body?.targetCategories ?? [] }, log),
    ),
  ),
);
app.get('/api/reviews/analyses', (req, res) => res.json(listAnalyses(req.query.datasetId as string | undefined)));
app.get('/api/reviews/analyses/:id/sheet.csv', (req, res) => {
  const a = getAnalysis(req.params.id);
  if (!a) return res.status(404).send('Not found');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="pain-points-${a.id}.csv"`);
  res.send(toCsv(a));
});

// ---------- static (production) ----------
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
});

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`System X API on http://localhost:${PORT}`));
