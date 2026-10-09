import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import type { InpaintSettings, ModelName, Project, Round } from '../shared/types.ts';
import { DATA_DIR, list, load, newId, projectDir, save, writeFile } from './store.ts';
import { runProcess1 } from './pipeline1.ts';
import { P2_STEPS, runRound, type MaskInfo } from './pipeline2.ts';
import { runProcess3 } from './pipeline3.ts';
import { dataUrlToBuffer, normaliseMask } from './svg.ts';

const app = express();
app.use(express.json({ limit: '30mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const MODELS: ModelName[] = ['haiku', 'sonnet', 'opus'];

const get = (id: string): Project => {
  const p = load(id);
  if (!p) throw Object.assign(new Error('project not found'), { status: 404 });
  return p;
};
const wrap =
  (fn: (req: express.Request, res: express.Response) => unknown) =>
  async (req: express.Request, res: express.Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      res.status((e as { status?: number }).status ?? 400).json({ error: (e as Error).message });
    }
  };

app.get('/api/projects', wrap((_req, res) => res.json(list())));
app.get('/api/projects/:id', wrap((req, res) => res.json(get(String(req.params.id)))));

// Process 1 trigger: reference_image + description submitted.
app.post(
  '/api/projects',
  upload.single('reference_image'),
  wrap((req, res) => {
    const file = req.file;
    const description = String(req.body.description ?? '').trim();
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.mimetype)) throw new Error('reference image (PNG, JPEG or WebP) is required');
    if (!description) throw new Error('description is required');
    const numViews = Math.min(8, Math.max(2, Number(req.body.numViews) || 4));
    const model = (MODELS.includes(req.body.model) ? req.body.model : 'sonnet') as ModelName;
    const id = newId();
    fs.mkdirSync(projectDir(id), { recursive: true });
    const ext = file.mimetype.split('/')[1].replace('jpeg', 'jpg');
    const p: Project = {
      id,
      createdAt: new Date().toISOString(),
      referenceImageFile: writeFile(id, `reference_image.${ext}`, file.buffer),
      description,
      numViews,
      model,
      p1: { status: 'idle', steps: [] },
      rounds: [],
      p3: { status: 'idle' },
    };
    save(p);
    void runProcess1(p);
    res.json(p);
  }),
);

app.post(
  '/api/projects/:id/rerun',
  wrap((req, res) => {
    const p = get(String(req.params.id));
    if (p.p1.status === 'running') throw new Error('process 1 is already running');
    p.rounds = [];
    p.acceptedRound = undefined;
    p.p3 = { status: 'idle' };
    void runProcess1(p);
    res.json(p);
  }),
);

// Process 2 trigger: human select + specify submitted.
app.post(
  '/api/projects/:id/rounds',
  wrap((req, res) => {
    const p = get(String(req.params.id));
    if (p.p1.status !== 'done' || !p.p1.views) throw new Error('process 1 has not finished');
    if (p.rounds.some((r) => r.status === 'running')) throw new Error('a round is already running');
    const selected = [...new Set((req.body.selectedViews as number[]) ?? [])].map(Number).sort((a, b) => a - b);
    if (!selected.length || selected.some((i) => !p.p1.views![i])) throw new Error('select at least one view');
    const inpaintPrompt = String(req.body.inpaintPrompt ?? '').trim();
    if (!inpaintPrompt) throw new Error('inpaint prompt is required');
    const st = req.body.settings ?? {};
    const settings: InpaintSettings = {
      strength: ['subtle', 'moderate', 'strong'].includes(st.strength) ? st.strength : 'moderate',
      crossViewConsistency: st.crossViewConsistency !== false,
      model: MODELS.includes(st.model) ? st.model : 'sonnet',
    };
    const id = (p.rounds.at(-1)?.id ?? 0) + 1;
    const masks: MaskInfo[] = [];
    const maskFiles: Record<number, string> = {};
    for (const i of selected) {
      const raw = req.body.masks?.[i];
      if (!raw) throw new Error(`paint a mask on view ${i}`);
      const m = normaliseMask(dataUrlToBuffer(raw));
      if (!m.bbox || m.coverage < 0.0005) throw new Error(`the mask on view ${i} is empty`);
      masks.push({ png: m.png, bbox: m.bbox });
      maskFiles[i] = writeFile(p.id, `r${id}-mask${i}.png`, m.png);
    }
    const round: Round = {
      id,
      status: 'running',
      steps: P2_STEPS.map((s) => ({ ...s, status: 'pending' })),
      selectedViews: selected,
      inpaintPrompt,
      maskFiles,
      settings,
    };
    p.rounds.push(round);
    save(p);
    void runRound(p, round, masks);
    res.json(p);
  }),
);

// human evaluate: decision on views_2.
app.post(
  '/api/projects/:id/rounds/:rid/decision',
  wrap((req, res) => {
    const p = get(String(req.params.id));
    const r = p.rounds.find((x) => x.id === Number(String(req.params.rid)));
    if (!r || r.status !== 'review') throw new Error('round is not awaiting review');
    const decision = req.body.decision;
    if (decision !== 'accept' && decision !== 'refine') throw new Error('decision must be accept or refine');
    r.decision = decision;
    if (decision === 'accept') {
      for (const o of p.rounds) if (o.status === 'accepted') o.status = 'discarded';
      r.status = 'accepted';
      p.acceptedRound = r.id;
    } else {
      r.status = 'discarded';
    }
    save(p);
    res.json(p);
  }),
);

// Process 3 trigger.
app.post(
  '/api/projects/:id/reconstruct',
  wrap((req, res) => {
    const p = get(String(req.params.id));
    if (!p.acceptedRound) throw new Error('accept an edited view set first');
    if (p.p3.status === 'running') throw new Error('already running');
    void runProcess3(p);
    res.json(p);
  }),
);

app.use('/files/:id', (req, res, next) => {
  try {
    express.static(projectDir(String(req.params.id)))(req, res, next);
  } catch {
    res.sendStatus(404);
  }
});

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|files).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Mark runs interrupted by a restart as failed.
for (const { id } of list()) {
  const p = load(id)!;
  let dirty = false;
  if (p.p1.status === 'running') (p.p1.status = 'error'), (dirty = true);
  for (const r of p.rounds) if (r.status === 'running') (r.status = 'error'), (r.error = 'interrupted'), (dirty = true);
  if (p.p3.status === 'running') (p.p3.status = 'error'), (p.p3.error = 'interrupted'), (dirty = true);
  if (dirty) save(p);
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`System X server on http://localhost:${port} (data: ${DATA_DIR})`));
