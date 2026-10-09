import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, save, state } from './store.js';
import type { Clip, Paper, Work } from './types.js';
import { findMarkers, parsePdf, resolveMarkers } from './pipeline/parsePdf.js';
import { downloadPdf, findArxivPdf, getWork, resolveBibliographic } from './scholar.js';
import { runEvents, startRun } from './pipeline/generateThreads.js';

const app = express();
app.use(express.json({ limit: '20mb' }));
const PDF_DIR = path.join(DATA_DIR, 'pdfs');
fs.mkdirSync(PDF_DIR, { recursive: true });

const paperSummary = (p: Paper) => ({
  id: p.id,
  title: p.title,
  work: p.work ? { ...p.work, referencedWorks: undefined } : null,
  bibliographySize: p.bibliography.length,
});

app.get('/api/state', (_req, res) => {
  res.json({
    papers: Object.values(state.papers).map(paperSummary),
    clips: state.clips,
    runs: state.runs.map(({ contexts: _c, hierarchy: _h, rankedPapers: _r, ...r }) => r),
    outline: state.outline,
  });
});

/** tool_6 (reader): register a PDF as a paper — parse its bibliography and match it to a scholarly record. */
async function registerPaper(file: string, work: Work | null): Promise<Paper> {
  const existing = Object.values(state.papers).find((p) => p.pdfFile === path.basename(file));
  if (existing) return existing;
  const parsed = await parsePdf(file);
  if (!work) work = await resolveBibliographic(parsed.title).catch(() => null);
  const paper: Paper = {
    id: crypto.randomUUID().slice(0, 8),
    title: work?.title || parsed.title,
    pdfFile: path.basename(file),
    work,
    bibliography: parsed.bibliography,
    createdAt: Date.now(),
  };
  state.papers[paper.id] = paper;
  save();
  return paper;
}

async function pdfForWork(work: Work): Promise<string | null> {
  for (const u of work.pdfUrls || []) {
    const f = await downloadPdf(u);
    if (f) return f;
  }
  const arxiv = await findArxivPdf(work.title).catch(() => null);
  return arxiv ? downloadPdf(arxiv) : null;
}

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e) => res.status(500).json({ error: (e as Error).message }));

// Upload a PDF the scholar wants to read.
app.post(
  '/api/papers/upload',
  express.raw({ type: 'application/pdf', limit: '60mb' }),
  wrap(async (req, res) => {
    const buf = req.body as Buffer;
    if (!buf?.length || buf.subarray(0, 5).toString() !== '%PDF-') return res.status(400).json({ error: 'Not a PDF' });
    const file = path.join(PDF_DIR, crypto.createHash('sha1').update(buf).digest('hex') + '.pdf');
    fs.writeFileSync(file, buf);
    res.json(paperSummary(await registerPaper(file, null)));
  }),
);

// Open a paper by DOI, arXiv id/URL or PDF URL.
app.post(
  '/api/papers/open',
  wrap(async (req, res) => {
    const q = String(req.body.query || '').trim();
    let file: string | null = null;
    let work: Work | null = null;
    const arxiv = q.match(/(\d{4}\.\d{4,5})(v\d+)?/);
    const doi = q.match(/10\.\d{4,9}\/\S+/);
    if (/^https?:.*\.pdf$/i.test(q)) file = await downloadPdf(q);
    else if (arxiv) {
      work = await getWork(`10.48550/arXiv.${arxiv[1]}`).catch(() => null);
      file = await downloadPdf(`https://arxiv.org/pdf/${arxiv[1]}`);
    } else if (doi) {
      work = await getWork(doi[0]);
      if (work) file = await pdfForWork(work);
    }
    if (!file) return res.status(404).json({ error: 'No open-access PDF found. Try an arXiv id or upload the PDF.' });
    res.json(paperSummary(await registerPaper(file, work)));
  }),
);

// Process 6 — [tool_6 execute]: selected_reference -> paper_2
app.post(
  '/api/papers/open-reference',
  wrap(async (req, res) => {
    let work: Work | null = req.body.work || null;
    if (work?.id) work = (await getWork(work.id).catch(() => null)) || work;
    if (!work && req.body.raw) work = await resolveBibliographic(String(req.body.raw));
    if (!work) return res.status(404).json({ error: 'Could not identify this reference.' });
    const already = Object.values(state.papers).find((p) => p.work?.id === work!.id);
    if (already) return res.json(paperSummary(already));
    const file = await pdfForWork(work);
    if (!file) return res.status(404).json({ error: `No open-access PDF found for "${work.title}".` });
    res.json(paperSummary(await registerPaper(file, work)));
  }),
);

app.get('/api/papers/:id/pdf', (req, res) => {
  const p = state.papers[req.params.id];
  if (!p) return res.status(404).end();
  res.type('application/pdf').sendFile(path.join(PDF_DIR, p.pdfFile));
});

// Process 1 — [human select]: paper -> saved_clips. Clips must cite prior work.
app.post('/api/clips', (req, res) => {
  const paper = state.papers[req.body.paperId];
  const text = String(req.body.text || '').replace(/\s+/g, ' ').trim();
  if (!paper) return res.status(400).json({ error: 'Unknown paper' });
  if (text.length < 20) return res.status(400).json({ error: 'Select a longer passage.' });
  const markers = findMarkers(text);
  if (!markers.length)
    return res.status(400).json({ error: 'This passage cites no prior work. Clips must include citation markers like [12] or (Smith et al., 2020).' });
  const resolved = resolveMarkers(markers, paper.bibliography);
  const clip: Clip = {
    id: crypto.randomUUID().slice(0, 8),
    paperId: paper.id,
    paperTitle: paper.title,
    text,
    markers: markers.map((m) => m.text),
    page: req.body.page,
    createdAt: Date.now(),
  };
  state.clips.unshift(clip);
  save();
  res.json({
    clip,
    warning: resolved.length ? undefined : 'Citation markers were found but could not be matched to this paper\'s reference list.',
    citedReferences: resolved.map((r) => r.raw),
  });
});

app.delete('/api/clips/:id', (req, res) => {
  state.clips = state.clips.filter((c) => c.id !== req.params.id);
  save();
  res.json({ ok: true });
});

// Process 2 — start a thread generation run with the selected clips.
app.post('/api/runs', (req, res) => {
  const ids: string[] = req.body.clipIds || [];
  const clips = state.clips.filter((c) => ids.includes(c.id));
  if (!clips.length) return res.status(400).json({ error: 'Select at least one clip.' });
  const run = startRun(clips);
  res.json({ id: run.id });
});

app.get('/api/runs/:id', (req, res) => {
  const run = state.runs.find((r) => r.id === req.params.id);
  run ? res.json(run) : res.status(404).end();
});

app.delete('/api/runs/:id', (req, res) => {
  state.runs = state.runs.filter((r) => r.id !== req.params.id || r.status === 'running');
  save();
  res.json({ ok: true });
});

app.get('/api/runs/:id/events', (req, res) => {
  const run = state.runs.find((r) => r.id === req.params.id);
  if (!run) return res.status(404).end();
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (r: typeof run) =>
    res.write(`data: ${JSON.stringify({ status: r.status, stage: r.stage, error: r.error, log: r.log.slice(-1)[0] })}\n\n`);
  send(run);
  if (run.status !== 'running') return res.end();
  const on = (r: typeof run) => {
    send(r);
    if (r.status !== 'running') res.end();
  };
  runEvents.on(run.id, on);
  req.on('close', () => runEvents.off(run.id, on));
});

// Processes 4/5 — persist the outline after each composition or modification.
app.put('/api/outline', (req, res) => {
  state.outline = req.body;
  save();
  res.json({ ok: true });
});

const dist = path.resolve(process.cwd(), 'client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
