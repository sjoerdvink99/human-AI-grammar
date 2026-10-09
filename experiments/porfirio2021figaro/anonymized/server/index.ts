import express from 'express';
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { CATEGORIES, emptyProject, type Anchor, type Category, type Clip, type ContentLabel, type Project } from '../shared/types';
import { samplePlan } from '../shared/samplePlan';
import { validatePlan } from '../shared/geometry';
import { assignRooms, composeTables, modifyTables, renderPlanSvg, selectSpans, translateGraph } from '../shared/tools/tool1_core';
import { extractZones } from '../shared/tools/tool2_extract';
import { composeGraph, translateTables } from '../shared/tools/tool4_compiler';
import { transcribe } from './tool3_transcribe';
import { classifyTranscripts } from './model';

const run = promisify(execFile);
const DATA = resolve(process.env.DATA_DIR || 'data');
const AUDIO = join(DATA, 'audio');
const PROJECT = join(DATA, 'project.json');
mkdirSync(AUDIO, { recursive: true });

let project: Project = existsSync(PROJECT) ? JSON.parse(readFileSync(PROJECT, 'utf8')) : emptyProject();
const save = () => writeFileSync(PROJECT, JSON.stringify(project, null, 2));

/** Downstream order of derived state; re-running a step clears everything after it. */
const ORDER: (keyof Project)[] = ['r2', 'r6', 'r7', 'r8', 'r9_1', 'r10_1', 'r11', 'r9_2', 'r10_2', 'r12', 'r13', 'r14'];
function clearAfter(key: keyof Project | 'r5') {
  const i = key === 'r5' ? ORDER.indexOf('r6') - 1 : ORDER.indexOf(key);
  for (const k of ORDER.slice(i + 1)) delete project[k];
}
function need<K extends keyof Project>(...keys: K[]): void {
  const missing = keys.filter((k) => project[k] === undefined);
  if (missing.length) throw Object.assign(new Error(`Run the earlier step first (missing ${missing.join(', ')})`), { status: 409 });
}

const app = express();
app.use(express.json({ limit: '60mb' }));

type H = (req: express.Request) => unknown | Promise<unknown>;
const route = (fn: H): express.RequestHandler => async (req, res) => {
  try {
    const out = await fn(req);
    save();
    res.json(out ?? project);
  } catch (e) {
    const err = e as Error & { status?: number };
    console.error(err.message);
    res.status(err.status ?? 400).json({ error: err.message });
  }
};

app.get('/api/state', route(() => project));
app.get('/api/sample-plan', (_req, res) => res.json(samplePlan));

app.post('/api/reset', route(() => {
  project = emptyProject();
  return project;
}));

// ---------------- Process 1 ----------------
// Input r1 (sample or uploaded), then [tool_1 translate] r1 -> r2
app.post('/api/p1/translate', route((req) => {
  const plan = validatePlan(req.body?.plan ?? samplePlan);
  project = { ...emptyProject(), r4: project.r4, r1: plan };
  project.r2 = renderPlanSvg(plan);
}));

// ---------------- Process 2 ----------------
// [human specify] r3 anchors + r4 radius (clips are uploaded separately)
app.post('/api/p2/specify', route((req) => {
  need('r1', 'r2');
  const anchors = (req.body.anchors as Anchor[]) ?? project.r3;
  const radius = Number(req.body.radius ?? project.r4);
  if (!(radius > 0)) throw new Error('Radius must be positive');
  for (const a of anchors) if (!(a.x >= 0 && a.y >= 0 && a.x <= project.r1!.width && a.y <= project.r1!.height)) throw new Error('Anchor outside plan');
  project.r3 = anchors.map((a) => ({ id: a.id, x: Math.round(a.x), y: Math.round(a.y) }));
  project.r4 = radius;
  // drop clips whose anchor was removed
  for (const c of project.r5.filter((c) => !project.r3.some((a) => a.id === c.anchorId))) {
    try { unlinkSync(join(AUDIO, c.file)); } catch { /* ignore */ }
  }
  project.r5 = project.r5.filter((c) => project.r3.some((a) => a.id === c.anchorId));
  clearAfter('r5');
}));

// [human specify] r5: attach a recorded/uploaded clip to an anchor
app.post('/api/p2/clip', route((req) => {
  const { anchorId, mime, dataBase64, liveTranscript } = req.body as { anchorId: string; mime: string; dataBase64: string; liveTranscript?: string };
  if (!project.r3.some((a) => a.id === anchorId)) throw new Error('Unknown anchor');
  if (!/^audio\//.test(mime)) throw new Error('Clip must be audio');
  const ext = mime.includes('wav') ? 'wav' : mime.includes('ogg') ? 'ogg' : mime.includes('mpeg') ? 'mp3' : mime.includes('mp4') ? 'm4a' : 'webm';
  const old = project.r5.find((c) => c.anchorId === anchorId);
  if (old) try { unlinkSync(join(AUDIO, old.file)); } catch { /* ignore */ }
  const id = `clip_${anchorId}`;
  const file = `${id}_${randomUUID().slice(0, 8)}.${ext}`;
  writeFileSync(join(AUDIO, file), Buffer.from(dataBase64, 'base64'));
  const clip: Clip = { id, anchorId, file, mime, liveTranscript: liveTranscript?.slice(0, 5000), liveSource: 'speech-recognition' };
  project.r5 = [...project.r5.filter((c) => c.anchorId !== anchorId), clip];
  clearAfter('r5');
}));

// Optional authoring aid: synthesise a clip from typed text with macOS `say` (still a human-specified r5).
app.post('/api/p2/clip-tts', route(async (req) => {
  const { anchorId, text } = req.body as { anchorId: string; text: string };
  if (!project.r3.some((a) => a.id === anchorId)) throw new Error('Unknown anchor');
  if (!text?.trim()) throw new Error('Text is empty');
  const id = `clip_${anchorId}`;
  const file = `${id}_${randomUUID().slice(0, 8)}.wav`;
  try {
    await run('say', ['-o', join(AUDIO, file), '--data-format=LEI16@22050', text.slice(0, 2000)]);
  } catch {
    throw new Error('Text-to-speech is unavailable on this machine (needs macOS `say`). Record or upload audio instead.');
  }
  const old = project.r5.find((c) => c.anchorId === anchorId);
  if (old) try { unlinkSync(join(AUDIO, old.file)); } catch { /* ignore */ }
  project.r5 = [...project.r5.filter((c) => c.anchorId !== anchorId), { id, anchorId, file, mime: 'audio/wav', liveTranscript: text.trim(), liveSource: 'tts-script' }];
  clearAfter('r5');
}));

app.get('/api/audio/:file', (req, res) => {
  const f = req.params.file;
  if (!/^[\w.-]+$/.test(f)) return res.status(400).end();
  res.sendFile(join(AUDIO, f));
});

// [tool_2 extract] r3 + r4 -> r6
app.post('/api/p2/extract', route(() => {
  need('r1');
  if (project.r3.length === 0) throw new Error('Place at least one point on the plan');
  const missing = project.r3.filter((a) => !project.r5.some((c) => c.anchorId === a.id));
  if (missing.length) throw new Error(`Every point needs a clip (missing for ${missing.map((m) => m.id).join(', ')})`);
  project.r6 = extractZones(project.r3, project.r4, project.r1);
  clearAfter('r6');
}));

// [tool_1 assign] r6 -> r7
app.post('/api/p2/assign', route(() => {
  need('r1', 'r6');
  project.r7 = assignRooms(project.r1!, project.r6!);
  clearAfter('r7');
}));

// [tool_3 translate] r5 -> r8
app.post('/api/p2/transcribe', route(async () => {
  need('r6');
  project.r8 = await transcribe(project.r5, project.r6!, (f) => join(AUDIO, f));
  clearAfter('r8');
}));

// [model assign] r6 + r7 + r8 -> r9_1
app.post('/api/p2/classify', route(async () => {
  need('r6', 'r7', 'r8');
  project.r9_1 = await classifyTranscripts({ zones: project.r6!, rooms: project.r7!, transcripts: project.r8! });
  clearAfter('r9_1');
}));

// [tool_1 compose] r6 + r7 + r8 + r9 -> r10_1
app.post('/api/p2/compose', route(() => {
  need('r6', 'r7', 'r8', 'r9_1');
  project.r10_1 = composeTables(project.r6!, project.r7!, project.r8!, project.r9_1!);
  clearAfter('r10_1');
}));

// ---------------- Process 3 ----------------
// [tool_1 select] r10 + r8 + r9 -> r11
app.post('/api/p3/select', route(() => {
  need('r10_1', 'r8', 'r9_1');
  project.r11 = selectSpans(project.r10_1!, project.r8!, project.r9_1!);
  clearAfter('r11');
}));

// [human assign] -> r9_2
app.post('/api/p3/assign', route((req) => {
  need('r9_1', 'r11');
  const labels = req.body.labels as { zoneId: string; category: Category }[];
  const next: ContentLabel[] = project.r9_1!.map((l) => {
    const h = labels?.find((x) => x.zoneId === l.zoneId);
    if (!h) return l;
    if (!CATEGORIES.includes(h.category)) throw new Error(`Invalid category ${h.category}`);
    return h.category === l.category ? { ...l, confidence: 1, by: 'human', rationale: 'Confirmed by author' } : { zoneId: l.zoneId, category: h.category, confidence: 1, rationale: `Changed by author (model said ${l.category})`, by: 'human' };
  });
  project.r9_2 = next;
  clearAfter('r9_2');
}));

// [tool_1 modify] r10_1 + r9_2 -> r10_2
app.post('/api/p3/modify', route(() => {
  need('r10_1', 'r9_2');
  project.r10_2 = modifyTables(project.r10_1!, project.r9_2!);
  clearAfter('r10_2');
}));

// ---------------- Process 4 ----------------
app.post('/api/p4/translate', route(() => {
  need('r10_2');
  project.r12 = translateTables(project.r10_2!);
  clearAfter('r12');
}));
app.post('/api/p4/compose', route(() => {
  need('r12');
  project.r13 = composeGraph(project.r12!);
  clearAfter('r13');
}));

// ---------------- Process 5 ----------------
// [tool_1 translate] r13 -> r14   ([tool_5 execute] runs in the browser, see src/tool5_runtime.ts)
app.post('/api/p5/translate', route(() => {
  need('r13');
  project.r14 = translateGraph(project.r13!, project.r1);
  clearAfter('r14');
}));

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(resolve('dist')));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve('dist/index.html')));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
