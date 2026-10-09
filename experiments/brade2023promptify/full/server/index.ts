import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { extendSubject, steerSubject } from './processes/subject.js';
import { extendStyle } from './processes/style.js';
import { getCorpus } from './processes/corpus.js';
import { generateBatch, IMAGE_DIR, listImages, removeImages } from './processes/images.js';
import { imageModifiers, integrateModifier } from './processes/refine.js';
import { clusterLayout, clusterModifiers, positionBySimilarity } from './processes/organize.js';

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/images', express.static(IMAGE_DIR));

const route =
  (f: (body: any, req: Request) => Promise<unknown> | unknown) => async (req: Request, res: Response) => {
    try {
      res.json(await f(req.body ?? {}, req));
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: (e as Error).message });
    }
  };

const text = (v: unknown, name: string) => {
  const s = String(v ?? '').trim();
  if (!s) throw new Error(`${name} is required`);
  return s;
};

// Process 4 status (corpus is prepared at startup)
app.get('/api/corpus', route(async () => {
  const c = await getCorpus();
  return { communityPrompts: c.communityPrompts.length, modifiers: c.modifierCorpus.length };
}));

// Process 1
app.post('/api/subject/extend', route((b) => extendSubject(text(b.atomicSubject, 'atomicSubject'))));
// Process 2
app.post('/api/subject/steer', route((b) => steerSubject(b.subjectHistory ?? [], text(b.steeringInstruction, 'steeringInstruction'))));
// Process 5
app.post('/api/style/extend', route((b) => {
  const s: string[] = (b.subjectSuggestions ?? []).map(String).filter(Boolean);
  if (!s.length) throw new Error('subjectSuggestions required');
  return extendStyle(s, text(b.atomicStyle, 'atomicStyle'));
}));
// Process 8
app.get('/api/images', route(() => listImages()));
app.post('/api/images/generate', route((b) => generateBatch(text(b.imagePrompt, 'imagePrompt'), String(b.negativePrompt ?? ''), b.generationSettings ?? {})));
app.post('/api/images/:id/modifiers', route((b, req) => imageModifiers(String(req.params.id), String(b.imagePrompt ?? ''))));
// Process 8 + 14
app.post('/api/prompt/integrate', route((b) => integrateModifier(text(b.imagePrompt, 'imagePrompt'), text(b.modifier, 'modifier'))));
// Process 9
app.post('/api/layout', route((b) => positionBySimilarity((b.imageIds ?? []).map(String))));
// Process 10
app.post('/api/cluster', route((b) => clusterLayout(b.imageLayout ?? {}, b.k ? Number(b.k) : undefined)));
// Process 13
app.post('/api/cluster/modifiers', route((b) => clusterModifiers(b.clusterMemberships ?? {})));
// Process 17
app.post('/api/images/remove', route((b) => removeImages((b.imageIds ?? []).map(String))));

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`System X server on http://localhost:${port}`);
  getCorpus().catch((e) => console.error('[corpus] failed', e)); // Process 4 runs before interactive use
});
