import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { translateIntent, generatePlans, summarizeDocuments, generateSpecs, composeFeedbackIntent } from './model.js';
import { matchDocuments } from './docs.js';
import { executeSpec } from './execute.js';
import { composeHistory } from './history.js';
import type { RepairContext } from '../shared/types.js';

const app = express();
app.use(express.json({ limit: '25mb' }));

function route(fn: (body: any) => Promise<unknown> | unknown) {
  return async (req: Request, res: Response) => {
    const started = Date.now();
    try {
      const out = await fn(req.body ?? {});
      console.log(`${req.path} ok ${Date.now() - started}ms`);
      res.json(out);
    } catch (e) {
      console.error(`${req.path} failed:`, (e as Error).message);
      res.status(400).json({ error: (e as Error).message });
    }
  };
}

function ctxOf(body: any): RepairContext {
  if (body.history) return { kind: 'history', history: body.history };
  if (typeof body.intent === 'string' && body.intent.trim()) return { kind: 'intent', intent: body.intent };
  throw new Error('intent or history is required');
}

// process 1 — [model_1 translate]~
app.post(
  '/api/intent',
  route(async (b) => {
    if (!b.question?.trim() && !b.defectiveSpec?.trim()) throw new Error('question or defective spec required');
    return { intent: await translateIntent({ question: b.question ?? '', defectiveSpec: b.defectiveSpec ?? '', images: b.images ?? [] }) };
  }),
);
// processes 2 & 4 — [model_2 generate]~ plans
app.post('/api/plans', route(async (b) => ({ plans: await generatePlans(ctxOf(b)) })));
// processes 2 & 4 — [tool_1 match]
app.post(
  '/api/match',
  route((b) => {
    if (!Array.isArray(b.plans) || !b.plans.length) throw new Error('plans required');
    return { documents: matchDocuments(b.plans) };
  }),
);
// processes 2 & 4 — [model_2 compose]~ summaries
app.post('/api/summaries', route(async (b) => ({ summaries: await summarizeDocuments(ctxOf(b), b.plans ?? [], b.documents ?? []) })));
// processes 2 & 4 — [model_2 generate]~ specs
app.post('/api/specs', route(async (b) => ({ candidates: await generateSpecs(ctxOf(b), b.documents ?? [], b.summaries ?? []) })));
// processes 2, 4, 5 — [tool_2 execute]
app.post(
  '/api/execute',
  route(async (b) => {
    if (typeof b.spec !== 'string') throw new Error('spec required');
    return executeSpec(b.spec);
  }),
);
// processes 3 & 4 — [model_2 compose]~ feedback intent
app.post(
  '/api/feedback-intent',
  route(async (b) => ({
    feedbackIntent: await composeFeedbackIntent({
      context: ctxOf(b),
      spec: String(b.spec ?? ''),
      annotatedView: b.annotatedView ?? null,
      annotations: b.annotations ?? [],
      feedbackText: String(b.feedbackText ?? ''),
      viewSize: b.viewSize ?? { width: 0, height: 0 },
    }),
  })),
);
// processes 3 & 4 — [tool_3 compose]
app.post('/api/history', route((b) => ({ history: composeHistory(b) })));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
