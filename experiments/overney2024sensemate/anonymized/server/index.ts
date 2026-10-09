import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { store, save, findSuggestion } from './store.ts';
import { suggestCodes } from './pipeline.ts';
import {
  assignAppliedCode,
  composeExcerpt,
  composeRelatedPassages,
  composeSegment,
  extractCodeEntry,
  translatePhraseMap,
} from './tools.ts';
import type { PassageVerdict, Span, Verdict } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

const doc = (id: string) => {
  const d = store.documents.find((x) => x.id === id);
  if (!d) throw Object.assign(new Error('Document not found'), { status: 404 });
  return d;
};

const isSpan = (s: any, len: number): s is Span =>
  s && Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end <= len && s.start < s.end;

// Process 1: r1* + r2
app.get('/api/state', (_req, res) => {
  res.json({ documents: store.documents, codebook: store.codebook });
});

// Everything known about r3
app.get('/api/documents/:id', (req, res) => {
  const d = doc(req.params.id);
  const suggestions = store.suggestions[d.id] ?? [];
  res.json({
    document: d,
    documentCodes: store.documentCodes[d.id] ?? [],
    salience: store.salience[d.id] ?? null,
    suggestions,
    verdicts: Object.fromEntries(suggestions.filter((s) => store.verdicts[s.id]).map((s) => [s.id, store.verdicts[s.id]])),
    appliedCodes: store.appliedCodes[d.id] ?? {},
    excerpts: store.excerpts.filter((e) => e.docId === d.id),
    segments: store.segments.filter((s) => s.docId === d.id),
  });
});

// Process 1: [human assign] → r4*
app.put('/api/documents/:id/codes', (req, res) => {
  const d = doc(req.params.id);
  const valid = new Set(store.codebook.codes.map((c) => c.id));
  const codes: string[] = Array.isArray(req.body.codes) ? req.body.codes.filter((c: string) => valid.has(c)) : [];
  store.documentCodes[d.id] = [...new Set(codes)];
  save();
  res.json({ documentCodes: store.documentCodes[d.id] });
});

// Process 2: r2 + r5 → [tool extract] → r6 + r7
app.get('/api/codebook/:codeId', (req, res) => {
  res.json(extractCodeEntry(store.codebook, req.params.codeId));
});

// Process 3: streamed NDJSON progress, ending with r12*
app.post('/api/documents/:id/suggest', async (req, res) => {
  const d = store.documents.find((x) => x.id === req.params.id);
  if (!d) return res.status(404).json({ error: 'Document not found' });
  res.setHeader('Content-Type', 'application/x-ndjson');
  const send = (o: unknown) => res.write(JSON.stringify(o) + '\n');
  try {
    const { salience, suggestions } = await suggestCodes(d, store.codebook, (stage, data) => send({ stage, ...(data as object) }));
    // a new round replaces the previous suggestions and their verdicts
    for (const old of store.suggestions[d.id] ?? []) delete store.verdicts[old.id];
    store.appliedCodes[d.id] = {};
    store.salience[d.id] = salience;
    store.suggestions[d.id] = suggestions;
    save();
  } catch (e: any) {
    send({ stage: 'error', error: e.message });
  }
  res.end();
});

// Process 4: [human evaluate] → r14; Process 5: [tool assign] → r15
app.post('/api/suggestions/:id/verdict', (req, res) => {
  const s = findSuggestion(req.params.id);
  if (!s) return res.status(404).json({ error: 'Suggestion not found' });
  const verdict: Verdict = req.body.verdict;
  if (verdict !== 'accept' && verdict !== 'reject') return res.status(400).json({ error: 'verdict must be accept or reject' });
  store.verdicts[s.id] = verdict;
  const appliedCode = assignAppliedCode(s, verdict);
  (store.appliedCodes[s.docId] ??= {})[s.id] = appliedCode;
  save();
  res.json({ verdict, appliedCode });
});

// Process 6: r16 → [tool translate] → r17
app.post('/api/phrase-map', (req, res) => {
  const d = doc(req.body.docId);
  if (!isSpan(req.body.span, d.text.length)) return res.status(400).json({ error: 'bad span' });
  res.json({ svg: translatePhraseMap(d, req.body.span) });
});

// Process 7: r18 → [tool compose] → r19
app.post('/api/excerpts', (req, res) => {
  const d = doc(req.body.docId);
  if (!isSpan(req.body.span, d.text.length)) return res.status(400).json({ error: 'bad span' });
  const excerpt = composeExcerpt(d, req.body.span);
  store.excerpts.push(excerpt);
  save();
  res.json(excerpt);
});
app.delete('/api/excerpts/:id', (req, res) => {
  store.excerpts = store.excerpts.filter((e) => e.id !== req.params.id);
  save();
  res.json({ ok: true });
});

// Process 8: r3 + r13 + r14 → [tool compose] → r20*, with stored r21*
app.get('/api/suggestions/:id/related', (req, res) => {
  const s = findSuggestion(req.params.id);
  if (!s) return res.status(404).json({ error: 'Suggestion not found' });
  const verdict = store.verdicts[s.id];
  if (!verdict) return res.status(409).json({ error: 'Evaluate the suggestion first' });
  const verdicts = store.passageVerdicts[s.id] ?? {};
  const passages = composeRelatedPassages(doc(s.docId), store.codebook, s, verdict).map((p) => ({
    ...p,
    verdict: verdicts[`${p.start}-${p.end}`],
  }));
  res.json({ passages });
});

// Process 8: [human evaluate] → r21*
app.post('/api/suggestions/:id/related-verdict', (req, res) => {
  const s = findSuggestion(req.params.id);
  if (!s) return res.status(404).json({ error: 'Suggestion not found' });
  const v: PassageVerdict = req.body.verdict;
  if (v !== 'applies' && v !== 'not') return res.status(400).json({ error: 'verdict must be applies or not' });
  (store.passageVerdicts[s.id] ??= {})[`${req.body.start}-${req.body.end}`] = v;
  save();
  res.json({ ok: true });
});

// Process 9: r22 + r23 → [tool compose] → r24
app.post('/api/segments', (req, res) => {
  const d = doc(req.body.docId);
  if (!isSpan(req.body.span, d.text.length)) return res.status(400).json({ error: 'bad span' });
  const segment = composeSegment(d, store.codebook, req.body.codeId, req.body.span);
  store.segments.push(segment);
  save();
  res.json(segment);
});
app.delete('/api/segments/:id', (req, res) => {
  store.segments = store.segments.filter((s) => s.id !== req.params.id);
  save();
  res.json({ ok: true });
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(err.status ?? 400).json({ error: err.message });
});

const dist = path.resolve('dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
