import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { ConceptVector, Doc, EditRequest } from '../shared/types.ts';
import { EditError } from './tools/concepts.ts';
import { Workspace } from './workspace.ts';

const app = express();
app.use(express.json({ limit: '50mb' }));
const ws = new Workspace();
if (ws.load()) console.log(`[workspace] restored "${ws.corpusName}" (${ws.documents.length} documents)`);

const wrap =
  (fn: (req: Request, res: Response) => unknown) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out);
    } catch (e) {
      next(e);
    }
  };

function sampleCorpus(): Doc[] {
  return JSON.parse(fs.readFileSync(path.resolve('data/sample_corpus.json'), 'utf8'));
}

app.get('/api/progress', (_req, res) => res.json(ws.progress));
app.get('/api/workspace', (_req, res) => res.json(ws.ready ? ws.view() : null));
app.get('/api/vocabulary', (_req, res) => res.json(ws.index ? [...ws.index.df.keys()].sort() : []));

// Process 1
app.post(
  '/api/init/extract',
  wrap(async (req) => {
    const { corpus, k } = req.body as { corpus: 'sample' | { name: string; docs: { title?: string; text: string }[] }; k?: number };
    let name = 'Sample corpus';
    let docs: Doc[];
    if (corpus === 'sample') docs = sampleCorpus();
    else {
      name = corpus.name || 'Uploaded corpus';
      docs = corpus.docs
        .filter((d) => d.text && d.text.trim().length > 20)
        .map((d, i) => ({ id: `d${String(i + 1).padStart(3, '0')}`, title: (d.title || d.text.slice(0, 50)).trim(), text: d.text.trim() }));
    }
    if (docs.length < 5) throw new EditError('A corpus needs at least 5 documents.');
    return ws.initExtract(name, docs, Math.max(2, Math.min(14, Number(k) || 8)));
  }),
);
app.post('/api/init/build', wrap((req) => ws.initBuild((req.body as { concepts: ConceptVector[] }).concepts)));

// Process 2
app.get('/api/topics/:id/documents', wrap((req) => ws.topicDocuments(String(req.params.id))));
app.get(
  '/api/documents/:id',
  wrap((req, res) => {
    const d = ws.documentDetail(String(req.params.id));
    if (!d) res.status(404).json({ error: 'document not found' });
    return d;
  }),
);

// Process 3
app.post('/api/concepts/edit', wrap((req) => ws.edit(req.body as EditRequest)));

// Process 4
app.post('/api/guide/start', wrap(() => ws.startTour()));
app.post('/api/guide/next', wrap(() => ws.guideNext()));
app.post(
  '/api/guide/respond',
  wrap((req) => {
    const { id, decision } = req.body as { id: string; decision: 'accept' | 'skip' };
    return ws.guideRespond(id, decision);
  }),
);

// Process 5
app.post('/api/projection/update', wrap(() => ws.updateProjection()));

// Process 6
app.post('/api/topics/update', wrap(() => ws.updateTopics()));

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof EditError ? 400 : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: err.message });
});

// production: serve the built client
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`server listening on http://localhost:${port}`));
