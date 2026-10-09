import express, { type Request, type Response } from 'express';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { buildVocabulary, matchKnowledge } from '../shared/retrieval.ts';
import { KnowledgeRecordSchema, type KnowledgeRecord } from '../shared/types.ts';
import * as steps from './steps.ts';
import { synthesizeSpeech } from './tts.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const KB_FILE = path.join(ROOT, 'data', 'knowledge.json');

// r4: (knowledge: artifact record)* — persisted knowledge base.
function loadKnowledge(): KnowledgeRecord[] {
  return z.array(KnowledgeRecordSchema).parse(JSON.parse(readFileSync(KB_FILE, 'utf8')));
}

const app = express();
app.use(express.json({ limit: '40mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (name: string, fn: Handler) =>
  app.post(`/api/${name}`, async (req: Request, res: Response) => {
    const t = Date.now();
    try {
      const out = await fn(req.body);
      console.log(`[${name}] ok ${Date.now() - t} ms`);
      res.json(out);
    } catch (e) {
      console.error(`[${name}] failed`, (e as Error).message);
      res.status(500).json({ error: (e as Error).message });
    }
  });

app.get('/api/knowledge', (_req, res) => res.json(loadKnowledge()));
app.put('/api/knowledge', (req, res) => {
  const parsed = z.array(KnowledgeRecordSchema).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
  const ids = new Set(parsed.data.map((r) => r.id));
  if (ids.size !== parsed.data.length) return res.status(400).json({ error: 'Knowledge ids must be unique' });
  writeFileSync(KB_FILE, JSON.stringify(parsed.data, null, 2));
  res.json(parsed.data);
});

// 1 [model_1 extract]
route('extract-objects', (b) => steps.detectObjects({ frame: b.frame, points: b.points ?? [], utterance: b.utterance ?? null }));
// 4 [model_2 extract]~
route('extract-intent', (b) => steps.extractIntent(b));
// 5 [model_3 translate]
route('embed', (b) => steps.embedIntent(b.intent, buildVocabulary(loadKnowledge())));
// 6 [tool_3 match]
route('match', async (b) => matchKnowledge(b.queryVector, loadKnowledge()));
// 7 [model_2 compose]~
route('compose', (b) => steps.composePlan(b.intent, b.retrieved, b.progress ?? null));
// 8 [model_2 select]
route('select-step', (b) => steps.selectStep(b.plan));
// 9 [model_2 generate]~
route('guidance', async (b) => ({ guidance: await steps.generateGuidance(b.plan, b.selection) }));
// 10 [model_4 translate]
route('speech', async (b) => (await synthesizeSpeech(String(b.text ?? ''))) ?? { dataUrl: null, engine: 'browser' });
// 13 [model_2 evaluate]~
route('evaluate', (b) => steps.evaluateAttempt(b));
// 14 [model_2 modify]~
route('modify', (b) => steps.modifyPlan(b));

const dist = path.join(ROOT, 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
