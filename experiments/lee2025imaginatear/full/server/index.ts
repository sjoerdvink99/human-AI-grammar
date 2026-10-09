import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Idea, Mode, SceneOp } from '../shared/types.js';
import { DATA, SCENE_DIR } from './paths.js';
import { getSession, save, currentGraph, executeScene, resetSession } from './store.js';
import { listLibrary } from './library.js';
import { localize, invalidate } from './localize.js';
import { brainstormIdea, brainstormSuggestions } from './agents.js';
import { startCommand, getJob, choose } from './jobs.js';
import { runPipeline } from '../pipeline/run.js';

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/data', express.static(DATA));

const wrap = (fn: (req: express.Request, res: express.Response) => unknown) => async (req: express.Request, res: express.Response) => {
  try { const v = await fn(req, res); if (!res.headersSent) res.json(v ?? { ok: true }); }
  catch (e) { console.error(e); res.status(400).json({ error: (e as Error).message }); }
};

// ---- process 1: offline scene understanding (also runnable via `npm run prepare-scene`)
let pipelineState: { running: boolean; log: string[]; error?: string } = { running: false, log: [] };
app.get('/api/pipeline', wrap(() => ({
  state: pipelineState,
  report: existsSync(`${SCENE_DIR}/pipeline.json`) ? JSON.parse(readFileSync(`${SCENE_DIR}/pipeline.json`, 'utf8')) : null,
})));
app.post('/api/pipeline/run', wrap(() => {
  if (pipelineState.running) throw new Error('pipeline already running');
  pipelineState = { running: true, log: [] };
  runPipeline((s) => pipelineState.log.push(s))
    .then(() => { invalidate(); resetSession(); pipelineState.running = false; })
    .catch((e) => { pipelineState.running = false; pipelineState.error = (e as Error).message; });
  return pipelineState;
}));

// ---- shared state
app.get('/api/state', wrap(() => {
  const s = getSession();
  return { sceneGraph: s.sceneGraphs.at(-1) ?? null, versions: s.sceneGraphs.length, ideas: s.ideas, chat: s.chat, selectedIdea: s.selectedIdea, userPose: s.userPose };
}));
app.post('/api/reset', wrap(() => { resetSession(); return { ok: true }; }));

// ---- process 2: localization (tool_7 match)
app.post('/api/localize', wrap((req) => {
  const r = localize(req.body.frames);
  getSession().userPose = r.pose; save();
  return r;
}));

// ---- process 3: manual ideas (human specify)
app.post('/api/ideas', wrap((req) => {
  const s = getSession();
  const text = String(req.body.text ?? '').trim().slice(0, 300);
  if (!text) throw new Error('empty idea');
  const idea: Idea = { id: Math.random().toString(36).slice(2, 9), text, source: req.body.source ?? 'manual', color: req.body.color ?? '#fff59d' };
  s.ideas.push(idea); save();
  return idea;
}));
app.delete('/api/ideas/:id', wrap((req) => { const s = getSession(); s.ideas = s.ideas.filter((i) => i.id !== req.params.id); save(); }));

// ---- process 4: AI-decided brainstorming (model_6, one idea)
app.post('/api/brainstorm/idea', wrap(async (req) => {
  const request = String(req.body.request ?? '').trim();
  if (!request) throw new Error('empty request');
  const idea = await brainstormIdea(currentGraph(), request);
  const s = getSession();
  const note: Idea = { id: Math.random().toString(36).slice(2, 9), text: `${idea.title} — ${idea.detail}`, source: 'ai-decided', color: '#b3e5fc' };
  s.ideas.push(note); save();
  return { idea, note };
}));

// ---- process 5: conversational brainstorming (loop); process 6: choose a suggestion
app.post('/api/brainstorm/chat', wrap(async (req) => {
  const request = String(req.body.request ?? '').trim();
  if (!request) throw new Error('empty request');
  const s = getSession();
  const r = await brainstormSuggestions(currentGraph(), s.chat, request);
  s.chat.push({ role: 'user', text: request });
  s.chat.push({ role: 'assistant', text: r.reply, suggestions: r.suggestions.map((x, i) => ({ id: `${s.chat.length}_${i}`, ...x })) });
  save();
  return s.chat;
}));
app.post('/api/brainstorm/select', wrap((req) => {
  const s = getSession();
  const sug = s.chat.flatMap((t) => t.suggestions ?? []).find((x) => x.id === req.body.id);
  if (!sug) throw new Error('unknown suggestion');
  s.selectedIdea = sug; save();
  return sug;
}));
app.post('/api/brainstorm/clear', wrap(() => { const s = getSession(); s.chat = []; s.selectedIdea = null; save(); }));

// ---- processes 7, 15, 16: library (tool_8 execute) and direct scene execution (tool_9 execute)
app.get('/api/library', wrap(() => listLibrary()));
app.post('/api/scene/execute', wrap((req) => executeScene(req.body as SceneOp)));

// ---- processes 8–14: voice commands
app.post('/api/command', wrap((req) => { if (req.body.pose) { getSession().userPose = req.body.pose; save(); } return startCommand(String(req.body.request ?? '').trim() || (() => { throw new Error('empty request'); })(), req.body.mode as Mode); }));
app.get('/api/jobs/:id', wrap((req) => getJob(String(req.params.id)) ?? (() => { throw new Error('no such job'); })()));
app.post('/api/jobs/:id/choose', wrap((req) => { choose(String(req.params.id), req.body); return { ok: true }; }));

const dist = resolve('dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|data).*/, (_req, res) => res.sendFile(`${dist}/index.html`));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
