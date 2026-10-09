import express, { type Request, type Response } from 'express';
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { matchFunctionDocs } from './cdocs.ts';
import * as X from './pipelines.ts';
import { DOCUMENTATION_REQUESTS, EXAMPLE_REQUESTS } from '../shared/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '1mb' }));

const text = z.string().trim().min(1).max(20_000);
const code = z.string().trim().min(1).max(50_000);
const threadSchema = z.object({
  id: z.string(), version: z.number(), system: z.enum(['v1', 'v2']),
  turns: z.array(z.object({ question: z.string(), answer: z.string(), kind: z.enum(['initial', 'followup', 'suggested_followup']) })),
});

function route<S extends z.ZodTypeAny>(url: string, schema: S, handler: (body: z.infer<S>) => Promise<unknown>) {
  app.post(url, async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    try {
      res.json(await handler(parsed.data));
    } catch (e) {
      console.error(url, e);
      res.status(502).json({ error: e instanceof Error ? e.message : 'Model call failed' });
    }
  });
}

// ---- v2 ----
route('/api/v2/general', z.object({ question: text }), (b) => X.generalV2(b.question)); // P1
route('/api/v2/pseudocode', z.object({ codeToken: z.string() }), (b) => X.pseudocodeFromToken(b.codeToken)); // P2
route('/api/v2/docs', z.object({ functionNames: z.array(z.string()) }), async (b) => ({ docs: matchFunctionDocs(b.functionNames) })); // P4
route('/api/v2/context', z.object({ code, question: text }), (b) => X.contextV2(b.code, b.question)); // P6
route('/api/v2/write', z.object({ requirements: text }), (b) => X.writeV2(b.requirements)); // P7
route('/api/v2/explain', z.object({ code }), (b) => X.explainV2(b.code)); // P8
route('/api/v2/fix', z.object({ code, context: z.string().max(5000).default('') }), (b) => X.fixV2(b.code, b.context)); // P10
route('/api/followup', z.object({ thread: threadSchema, question: text, suggested: z.boolean().default(false) }), // P12, P13, P23
  async (b) => ({ thread: await X.followup(b.thread, b.question, b.suggested) }));
route('/api/v2/feedback', z.object({ // P14
  threadId: z.string(), turnIndex: z.number().int().min(0),
  rating: z.enum(['helpful', 'not_helpful']), comment: z.string().max(2000).default(''),
}), async (b) => {
  await mkdir(path.join(root, 'data'), { recursive: true });
  await appendFile(path.join(root, 'data', 'feedback.jsonl'), JSON.stringify({ ...b, at: new Date().toISOString() }) + '\n');
  return { ok: true };
});

// ---- v1 ----
route('/api/v1/general', z.object({ question: text }), (b) => X.generalV1(b.question)); // P15
route('/api/v1/context', z.object({ code, question: text }), (b) => X.contextV1(b.code, b.question)); // P16
route('/api/v1/write', z.object({ requirements: text }), (b) => X.writeV1(b.requirements)); // P17
route('/api/v1/explain', z.object({ code }), (b) => X.explainV1(b.code)); // P18
route('/api/v1/fix', z.object({ code, context: z.string().max(5000).default('') }), (b) => X.fixV1(b.code, b.context)); // P19
route('/api/v1/keyword/example', z.object({ keyword: text, request: z.enum(EXAMPLE_REQUESTS) }), (b) => X.keywordExample(b.keyword, b.request)); // P20
route('/api/v1/keyword/docs', z.object({ keyword: text, request: z.enum(DOCUMENTATION_REQUESTS) }), (b) => X.keywordDocs(b.keyword, b.request)); // P21
route('/api/v1/keyword/question', z.object({ keyword: text, question: text }), (b) => X.keywordQuestion(b.keyword, b.question)); // P22

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.use((_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
