import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { DATA_DIR, fileUrl, jobs, save, state, uid } from './store.js';
import { chooseOption, execute, flows, runProcess1, startCommand } from './flows.js';
import * as M from './models.js';
import * as T from './tools.js';
import { modelLog } from './llm.js';
import { ACTIONS, type SceneOp } from './types.js';

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use('/files', express.static(DATA_DIR));
const upload = multer({ dest: path.join(DATA_DIR, 'uploads') });

type H = (req: express.Request, res: express.Response) => Promise<unknown> | unknown;
const wrap = (h: H) => async (req: express.Request, res: express.Response) => {
  try {
    const out = await h(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    res.status(400).json({ error: String((e as Error)?.message ?? e) });
  }
};
const needGraph = () => {
  if (!state.graph) throw new Error('No scene graph yet — run the scan (process 1) first.');
  return state.graph;
};

app.get('/api/state', wrap(() => ({ ...state, modelLog: modelLog.slice(-30) })));
app.get('/api/jobs/:id', wrap((req) => jobs.get(String(req.params.id)) ?? Promise.reject(new Error('unknown job'))));

// ---- P1: upload scan (photos + scan.json with poses and sparse depth) ----
const scanSchema = z.object({
  frames: z.array(
    z.object({
      position: z.tuple([z.number(), z.number(), z.number()]),
      quaternion: z.tuple([z.number(), z.number(), z.number(), z.number()]),
      fovY: z.number().min(10).max(150),
      sparseDepth: z.array(z.object({ u: z.number(), v: z.number(), z: z.number().positive() })).default([]),
    }),
  ).min(1).max(12),
});
app.post(
  '/api/scan',
  upload.fields([{ name: 'images', maxCount: 12 }, { name: 'scan', maxCount: 1 }]),
  wrap(async (req) => {
    const files = req.files as Record<string, Express.Multer.File[]>;
    const images = files.images ?? [];
    const scan = scanSchema.parse(JSON.parse(fs.readFileSync(files.scan[0].path, 'utf8')));
    if (scan.frames.length !== images.length) throw new Error(`scan.json has ${scan.frames.length} frames but ${images.length} images were uploaded`);
    const imgs = await Promise.all(
      images.map(async (f) => {
        const out = f.path + '.png';
        const meta = await sharp(f.path).png().toFile(out);
        return { file: out, width: meta.width, height: meta.height };
      }),
    );
    const job = runProcess1({
      images: imgs,
      poses: scan.frames.map((f) => ({ position: f.position, quaternion: f.quaternion, fovY: f.fovY })),
      sparse: scan.frames.map((f) => f.sparseDepth),
    });
    return { jobId: job.id };
  }),
);

// ---- P2: localize from photo(s) r11 → r12 ----
app.post(
  '/api/localize',
  upload.array('images', 4),
  wrap(async (req) => {
    const g = needGraph();
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) throw new Error('Upload at least one photo');
    const r11 = await Promise.all(
      files.map(async (f) => {
        const out = f.path + '.png';
        await sharp(f.path).png().toFile(out);
        return { file: out, url: fileUrl(out) };
      }),
    );
    state.userPose = await T.tool7Localize(g, r11);
    save();
    return { userPose: state.userPose, queryImages: r11.map((q) => q.url) };
  }),
);

// ---- P3: notes r13 ----
app.post('/api/notes', wrap((req) => {
  const text = z.string().min(1).max(2000).parse(req.body.text);
  state.notes.push({ id: uid('note_'), text, createdAt: new Date().toISOString() });
  save();
  return state.notes;
}));
app.delete('/api/notes/:id', wrap((req) => {
  state.notes = state.notes.filter((n) => n.id !== req.params.id);
  save();
  return state.notes;
}));

// ---- P4: question → answer ----
app.post('/api/ask', wrap(async (req) => {
  const question = z.string().min(1).parse(req.body.transcript);
  const answer = await M.model6Answer(needGraph(), question);
  const entry = { id: uid('qa_'), question, answer };
  state.qa.push(entry);
  save();
  return entry;
}));

// ---- P5: request → ideas (loop: speaking again appends a new round) / P6: pin one ----
app.post('/api/ideas', wrap(async (req) => {
  const request = z.string().min(1).parse(req.body.transcript);
  const ideas = await M.model6Ideas(needGraph(), request);
  const round = { id: uid('round_'), request, ideas };
  state.ideaRounds.push(round);
  save();
  return round;
}));
app.post('/api/ideas/select', wrap((req) => {
  state.pinnedIdea = z.string().min(1).parse(req.body.idea);
  save();
  return { pinnedIdea: state.pinnedIdea };
}));

// ---- P7: tool_8 execute (objects in view & reach) ----
app.post('/api/reachable', wrap(() => {
  const g = needGraph();
  if (!state.userPose) throw new Error('Localize yourself first (process 2).');
  return { candidates: T.tool8ObjectsInReach(g, state.userPose).map((o) => o.id) };
}));

// ---- tool_9 execute for direct operations (P7 move, P15 properties, P16 actions) ----
const opSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('move'), objectId: z.string(), placement: z.object({ position: z.tuple([z.number(), z.number()]), yawDeg: z.number() }) }),
  z.object({
    kind: z.literal('properties'), objectId: z.string(),
    props: z.object({ position: z.tuple([z.number(), z.number()]), elevation: z.number(), yawDeg: z.number(), scale: z.number().min(0.1).max(5), color: z.string() }),
  }),
  z.object({ kind: z.literal('action'), objectId: z.string(), action: z.enum(ACTIONS) }),
]);
app.post('/api/execute', wrap((req) => {
  const op = opSchema.parse(req.body) as SceneOp;
  return { graph: execute(op) };
}));

// ---- P8–P14: spoken commands ----
app.post('/api/command', wrap((req) => {
  needGraph();
  const transcript = z.string().min(1).parse(req.body.transcript);
  return startCommand(transcript, Boolean(req.body.chooseOptions));
}));
app.get('/api/flows/:id', wrap((req) => flows.get(String(req.params.id)) ?? Promise.reject(new Error('unknown flow'))));
app.post('/api/flows/:id/choose', wrap((req) => chooseOption(String(req.params.id), z.number().int().min(0).parse(req.body.index))));

app.get('/api/graph/:version', wrap((req) => {
  const f = path.join(DATA_DIR, 'graphs', `r10_${Number(req.params.version)}.json`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}));

app.post('/api/reset', wrap(() => {
  Object.assign(state, { scan: undefined, graph: undefined, graphHistory: [], userPose: undefined, notes: [], qa: [], ideaRounds: [], pinnedIdea: undefined });
  save();
}));

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/files).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port} (data: ${DATA_DIR})`));
