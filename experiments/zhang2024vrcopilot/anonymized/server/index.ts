import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './model.ts';
import { extractPrompt, generateLayoutPrompt, generateObjectPrompt, generateRegionsPrompt, generateScenePrompt } from './prompts.ts';
import { synthesize } from './tts.ts';
import * as S from '../shared/sanitize.ts';
import type { ExtractKind, LayoutRecord, ObjectRecord, Rect, RegionInstruction, SceneObjectRecord } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

const handle = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

const KINDS: ExtractKind[] = ['object', 'scene', 'layout', 'region'];

// model_2 extract: transcript (language) -> instruction record (r5 / r14 / r19 / r26)
app.post('/api/extract', handle(async (req) => {
  const kind = req.body.kind as ExtractKind;
  if (!KINDS.includes(kind)) throw new Error('bad kind');
  const transcript = String(req.body.transcript ?? '').slice(0, 2000);
  if (!transcript.trim()) throw new Error('empty transcript');
  const { prompt, schema } = extractPrompt(kind, transcript, String(req.body.context ?? '').slice(0, 500));
  const raw = await callModel('model_2', prompt, schema);
  return { request: S.requests[kind](raw) };
}));

// model_3 generate (P1): r5 -> r6 (artifact record)*
app.post('/api/generate/object', handle(async (req) => {
  const request = S.requests.object(req.body.request);
  const region = req.body.region as Rect | null;
  const { prompt, schema } = generateObjectPrompt(request, region && region.w > 0 && region.h > 0 ? region : null);
  const raw = await callModel<{ candidates?: unknown[] }>('model_3', prompt, schema);
  const candidates = (raw.candidates ?? []).map(S.objectRecord).filter((c): c is ObjectRecord => c !== null);
  if (!candidates.length) throw new Error('model returned no valid candidates — try regenerating');
  return { candidates };
}));

// model_3 generate (P3): r14 -> r15 (artifact record)*
app.post('/api/generate/scene', handle(async (req) => {
  const { prompt, schema } = generateScenePrompt(S.requests.scene(req.body.request));
  const raw = await callModel<{ objects?: unknown[] }>('model_3', prompt, schema);
  const objects = (raw.objects ?? []).map(S.sceneObjectRecord).filter((o): o is SceneObjectRecord => o !== null);
  if (!objects.length) throw new Error('model returned no valid objects — try regenerating');
  return { objects };
}));

// model_3 generate (P4): r19 -> r20 (artifact record)*
app.post('/api/generate/layout', handle(async (req) => {
  const { prompt, schema } = generateLayoutPrompt(S.requests.layout(req.body.request));
  const raw = await callModel<{ regions?: unknown[] }>('model_3', prompt, schema);
  const regions = (raw.regions ?? []).map(S.layoutRecord).filter((o): o is LayoutRecord => o !== null);
  if (!regions.length) throw new Error('model returned no valid regions — try regenerating');
  return { regions };
}));

// model_3 generate (P6): r32 (instruction record)* -> r15 (artifact record)*
app.post('/api/generate/regions', handle(async (req) => {
  const instructions: RegionInstruction[] = (Array.isArray(req.body.instructions) ? req.body.instructions : []).slice(0, 30).map((r: Record<string, unknown>) => ({
    ...S.sceneRect(r), regionId: String(r.regionId ?? ''), label: S.label(r.label), description: String(r.description ?? '').slice(0, 200), style: S.style(r.style),
  }));
  if (!instructions.length) throw new Error('layout is empty');
  const { prompt, schema } = generateRegionsPrompt(instructions);
  const raw = await callModel<{ objects?: unknown[] }>('model_3', prompt, schema);
  const byId = new Map(instructions.map((i) => [i.regionId, i]));
  const objects = (raw.objects ?? []).map(S.sceneObjectRecord).filter((o): o is SceneObjectRecord => o !== null)
    // enforce: one object per region, box equal to the region box
    .filter((o) => o.regionId && byId.has(o.regionId))
    .map((o) => { const r = byId.get(o.regionId!)!; return { ...o, x: r.x, y: r.y, w: r.w, h: r.h }; });
  if (!objects.length) throw new Error('model returned no valid region renderings — try regenerating');
  return { objects };
}));

// model_4 translate (P7): r34 language -> r35 audio
app.post('/api/tts', async (req, res) => {
  try {
    const audio = await synthesize(String(req.body.text ?? ''));
    res.type('audio/wav').send(audio);
  } catch (e) {
    res.status(501).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
