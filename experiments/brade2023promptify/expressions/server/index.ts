import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { community, loadCommunity, retrieveExamples } from './community';
import {
  model1ExpandStyle, model1ExpandSubject, model1Integrate, model1SteerSubject,
  model3GenerateImages, model4EmbedImages, model4MatchKeywords, model5Caption,
} from './models';
import {
  composeClusterIntegrationQuery, composeIntegrationQuery, composeStyleQueries,
  composeSteeredSubjectQuery, composeSubjectQuery,
} from './tools';
import type { GenerationSettings, IntegrationExample } from '../shared/types';

const ROOT = path.resolve(import.meta.dirname, '..');
const modifierCorpus: string[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/modifier_corpus.json'), 'utf8'));
const integrationExamples: IntegrationExample[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/integration_examples.json'), 'utf8'));

const app = express();
app.use(express.json({ limit: '10mb' }));

const str = (v: unknown, name: string, max = 2000) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw new HttpError(400, `${name} is required`);
  if (s.length > max) throw new HttpError(400, `${name} is too long`);
  return s;
};
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

const route = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn(req)); }
  catch (e) {
    const status = e instanceof HttpError ? e.status : 502;
    res.status(status).json({ error: (e as Error).message });
  }
};

app.get('/api/resources', route(async () => ({
  modifierCorpus,
  integrationExamples,
  community: { status: community.status, error: community.error, count: community.prompts.length },
})));

// P1: tool_1 compose → model_1 expand~
app.post('/api/subject/expand', route(async (req) => {
  const atomicSubject = str(req.body.atomicSubject, 'atomic subject', 200);
  const subjectQuery = composeSubjectQuery(atomicSubject);
  const subjectSuggestions = await model1ExpandSubject(subjectQuery);
  return { subjectQuery, subjectSuggestions };
}));

// P2: tool_1 compose → model_1 modify~
app.post('/api/subject/steer', route(async (req) => {
  const steeredSubjectQuery = composeSteeredSubjectQuery({
    atomicSubject: str(req.body.atomicSubject, 'atomic subject', 200),
    subjectPrompt: str(req.body.subjectPrompt, 'subject prompt'),
    subjectSuggestions: Array.isArray(req.body.subjectSuggestions) ? req.body.subjectSuggestions.map(String) : [],
    steeringInstruction: str(req.body.steeringInstruction, 'steering instruction', 500),
  });
  const subjectSuggestions = await model1SteerSubject(steeredSubjectQuery);
  return { steeredSubjectQuery, subjectSuggestions };
}));

// P5: model_2 translate → tool_2 match
app.post('/api/style/retrieve', route(async (req) => retrieveExamples(str(req.body.atomicStyle, 'style', 200), 6)));

// P5: tool_1 compose → model_1 expand~
app.post('/api/style/expand', route(async (req) => {
  const retrieved: string[] = Array.isArray(req.body.retrievedExamples) ? req.body.retrievedExamples.map(String) : [];
  const styleQueries = composeStyleQueries({
    subjectPrompt: str(req.body.subjectPrompt, 'subject prompt'),
    atomicStyle: str(req.body.atomicStyle, 'style', 200),
    retrievedExamples: retrieved.length ? retrieved : [''],
    count: 4,
  });
  const styledPrompts = await model1ExpandStyle(styleQueries);
  return { styleQueries, styledPrompts };
}));

// P8: model_3 generate~
app.post('/api/images/generate', route(async (req) => {
  const imagePrompt = str(req.body.imagePrompt, 'image prompt');
  const negativePrompt = typeof req.body.negativePrompt === 'string' ? req.body.negativePrompt.slice(0, 1000) : '';
  const s = req.body.settings ?? {};
  const settings: GenerationSettings = {
    numImages: Math.max(1, Math.min(6, Number(s.numImages) || 4)),
    aspect: ['square', 'landscape', 'portrait'].includes(s.aspect) ? s.aspect : 'square',
    detail: ['low', 'medium', 'high'].includes(s.detail) ? s.detail : 'medium',
    seed: Number.isFinite(Number(s.seed)) ? Math.floor(Number(s.seed)) : 42,
  };
  const results = await model3GenerateImages(imagePrompt, negativePrompt, settings);
  return {
    images: results.map((r) => ({ id: randomUUID().slice(0, 8), svg: r.svg, prompt: imagePrompt, negative: negativePrompt, seed: r.seed, createdAt: Date.now() })),
    requested: settings.numImages,
  };
}));

const imageList = (v: unknown) => {
  if (!Array.isArray(v) || v.length === 0) throw new HttpError(400, 'images are required');
  return v.slice(0, 12).map((im) => ({ id: String(im.id), svg: String(im.svg) }));
};

// P8 / P13: model_5 generate~
app.post('/api/images/caption', route(async (req) => ({ captions: await model5Caption(imageList(req.body.images)) })));

// P8 / P13: model_4 match
app.post('/api/images/match', route(async (req) => {
  const items = imageList(req.body.images).map((im, i) => ({ ...im, caption: String(req.body.images[i].caption ?? '') }));
  return { keywords: await model4MatchKeywords(items, modifierCorpus) };
}));

// P9: model_4 translate
app.post('/api/images/embed', route(async (req) => ({ embeddings: await model4EmbedImages(imageList(req.body.images)) })));

// P8 / P14: tool_1 compose → model_1 modify~
app.post('/api/prompt/integrate', route(async (req) => {
  const imagePrompt = str(req.body.imagePrompt, 'image prompt');
  const modifier = str(req.body.modifier, 'modifier', 200);
  const query = req.body.source === 'cluster'
    ? composeClusterIntegrationQuery(imagePrompt, modifier, integrationExamples)
    : composeIntegrationQuery(imagePrompt, modifier, integrationExamples);
  return { query, imagePrompt: await model1Integrate(query, modifier) };
}));

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(ROOT, 'dist')));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(ROOT, 'dist/index.html')));
}

const PORT = Number(process.env.PORT ?? 8787);
app.listen(PORT, () => {
  console.log(`System X API on http://localhost:${PORT}`);
  void loadCommunity(); // P4 runs once at start-up (embeddings cached on disk)
});
