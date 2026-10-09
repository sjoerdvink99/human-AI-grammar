import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { AXES } from '../shared/axes.js';
import type { IdeaBoard, GenSettings } from '../shared/types.js';
import { STYLES, BACKGROUNDS } from '../shared/types.js';
import { loadTable, loadJson, getPromptIndex, indexStatus } from './dataset.js';
import {
  composeIdeationPrompt, composeRevisionRequest, composePromptRequests,
  composeImageRefineRequest, composeClusterRefineRequest, topK,
} from './tools.js';
import {
  expandIdeas, reviseIdeas, embedTexts, expandPrompts, generateImage,
  captionImages, matchKeywords, embedImages, rewritePrompt,
} from './steps.js';

const vocabulary = loadJson<string[]>('vocabulary.json'); // r17*
const guidelines = loadJson<string[]>('guidelines.json'); // r18*

const app = express();
app.use(express.json({ limit: '20mb' }));

const route = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn(req)); }
  catch (e) { console.error(e); res.status(500).json({ error: (e as Error).message }); }
};
const str = (v: unknown, max = 2000) => String(v ?? '').trim().slice(0, max);

app.get('/api/resources', route(async () => ({ vocabulary, guidelines, axes: AXES, styles: STYLES, backgrounds: BACKGROUNDS })));

// ---- Process 1 ----
app.post('/api/ideas', route(async (req) => {
  const theme = str(req.body.theme, 300);
  if (!theme) throw new Error('theme is required');
  const prompt = composeIdeationPrompt(theme);          // tool_1 compose r1 -> r2
  const ideas = await expandIdeas(prompt);              // model_1 expand~ -> r3*
  return { prompt, ideas };
}));

// ---- Process 2 ----
app.post('/api/ideas/revise', route(async (req) => {
  const board = req.body.board as IdeaBoard;
  const feedback = str(req.body.feedback, 1000);
  if (!board?.ideas?.length || !feedback) throw new Error('board and feedback are required');
  const request = composeRevisionRequest(board, str(req.body.chosen, 300), feedback); // tool_1 compose -> r7
  const ideas = await reviseIdeas(request);                                           // model_1 modify~ -> r3_2
  return { request, ideas };
}));

// ---- Process 4 ----
app.get('/api/dataset', route(async () => ({ rows: loadTable(), status: indexStatus() })));
app.post('/api/dataset/embed', route(async () => {
  const idx = await getPromptIndex();
  return { status: 'ready', items: idx };
}));

// ---- Process 5 ----
app.post('/api/prompts', route(async (req) => {
  const idea = str(req.body.idea, 300);                 // r5
  const description = str(req.body.description, 1000); // r11
  const k = Math.max(1, Math.min(6, Number(req.body.k) || 4));
  const query = [idea, description].filter(Boolean).join('. ');
  if (!query) throw new Error('an idea or a description is required');
  const [index, [queryVec]] = await Promise.all([getPromptIndex(), embedTexts([query])]); // model_2 translate -> r12
  const references = topK(queryVec, index, k);                                            // tool_2 match -> r13*
  const requests = composePromptRequests(idea, description, references.map((r) => r.text)); // tool_1 compose -> r14*
  const prompts = await expandPrompts(requests, guidelines);                               // model_1 expand~ -> r15*
  return { queryVec, references, requests, prompts };
}));

// ---- Process 8 ----
app.post('/api/generate', route(async (req) => {
  const settings = req.body.settings as GenSettings;
  const svg = await generateImage(str(req.body.prompt), str(req.body.negative, 500), settings, Number(req.body.variant) || 0);
  return { svg };
}));

app.post('/api/caption', route(async (req) => {
  const images = (req.body.images ?? []) as { id: string; svg: string }[];
  return { captions: await captionImages(images) };
}));

app.post('/api/match', route(async (req) => {
  const items = (req.body.items ?? []) as { id: string; svg: string; caption: string }[];
  return { keywords: await matchKeywords(items, vocabulary) };
}));

app.post('/api/refine-image', route(async (req) => {
  const chosen = (req.body.chosen ?? []).map((s: unknown) => str(s, 200)).filter(Boolean) as string[]; // r26
  if (!chosen.length) throw new Error('select at least one suggestion');
  const request = composeImageRefineRequest(str(req.body.prompt), chosen, str(req.body.negative, 500)); // r27
  return { request, prompt: await rewritePrompt(request, guidelines) };                                   // -> r16
}));

// ---- Process 9 ----
app.post('/api/embed-images', route(async (req) => {
  const images = (req.body.images ?? []) as { id: string; svg: string }[];
  return { vectors: await embedImages(images) };
}));

// ---- Process 14 ----
app.post('/api/refine-cluster', route(async (req) => {
  const terms = (req.body.terms ?? []).map((s: unknown) => str(s, 100)).filter(Boolean) as string[]; // r43
  if (!terms.length) throw new Error('select at least one term');
  const direction = req.body.direction === 'less' ? 'less' : 'more';
  const request = composeClusterRefineRequest(str(req.body.prompt), terms, direction); // r44
  return { request, prompt: await rewritePrompt(request, guidelines) };                // -> r16_4
}));

const dist = path.resolve(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
