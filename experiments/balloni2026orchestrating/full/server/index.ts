// HTTP API. One endpoint per transformation so the client can show each step of process 1 as it runs.
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerQuestions, decomposeQuestions, extractViewPrompts, generateViews, optimizePrompts } from './process1';
import { refine } from './process2';
import { reconstruct3D } from './process3';
import { composeMetaPrompts, scoreViews } from './tool1';

const app = express();
app.use(express.json({ limit: '80mb' }));

const route = (fn: (body: any) => Promise<unknown> | unknown) => async (req: Request, res: Response) => {
  try {
    res.json(await fn(req.body ?? {}));
  } catch (e) {
    console.error(`[${req.path}]`, e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

// Process 1
app.post('/api/p1/generate', route((b) => generateViews(b.referenceImage, b.description).then((views) => ({ views }))));
app.post('/api/p1/extract', route((b) => extractViewPrompts(b.description).then((viewPrompts) => ({ viewPrompts }))));
app.post('/api/p1/decompose', route((b) => decomposeQuestions(b.viewPrompts).then((questionGraphs) => ({ questionGraphs }))));
app.post('/api/p1/answer', route((b) => answerQuestions(b.views, b.questionGraphs).then((answers) => ({ answers }))));
app.post('/api/p1/score', route((b) => ({ scores: scoreViews(b.questionGraphs, b.answers) })));
app.post('/api/p1/meta', route((b) => ({ metaPrompts: composeMetaPrompts(b.viewPrompts, b.scores, b.questionGraphs) })));
app.post('/api/p1/optimize', route((b) => optimizePrompts(b.metaPrompts).then((optimizedPrompts) => ({ optimizedPrompts }))));
// Process 2
app.post('/api/p2/refine', route((b) => refine(b.views, b.selectedViews, b.masks ?? {}, b.inpaintPrompt ?? '', b.settings ?? {})));
// Process 3
app.post('/api/p3/reconstruct', route((b) => reconstruct3D(b.views).then((object3d) => ({ object3d }))));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
const server = app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
server.requestTimeout = 0;
server.headersTimeout = 0;
