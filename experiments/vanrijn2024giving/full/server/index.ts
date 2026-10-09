import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import type { TagModality } from '../shared/types.ts';
import { factorAnalysis, matchByProfile, matchByRobot } from './analysis.ts';
import { finalizeVoice, initialConfig, nextTrial, submitChoice, trialFor } from './matching.ts';
import { nextRatingTask, ratingTable, submitRatings } from './rating.ts';
import { seed } from './seed.ts';
import { AUDIO_DIR, getDB, IMAGE_DIR, save } from './store.ts';
import { applyTagSubmission, labelItems, nextTagTask, tagSummary } from './tagging.ts';

const db = getDB();
seed(db);
save();
// resume any final voices that were interrupted
for (const c of Object.values(db.matchChains)) if (c.done && !c.finalVoiceUrl) finalizeVoice(c).catch(() => {});

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/media/audio', express.static(AUDIO_DIR));
app.use('/media/images', express.static(IMAGE_DIR));

type H = (req: Request, res: Response) => unknown | Promise<unknown>;
const h = (fn: H) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve(fn(req, res))
    .then((out) => {
      if (!res.headersSent) res.json(out ?? null);
    })
    .catch(next);
const modality = (req: Request): TagModality => (req.params.modality === 'voice' ? 'voice' : 'image');
const participant = (req: Request) => {
  const p = String(req.query.participant ?? req.body?.participant ?? '');
  if (!p) throw new Error('participant id required');
  return p;
};

// ---- overview / settings / content ----
app.get('/api/state', h(() => {
  const d = getDB();
  return {
    settings: d.settings,
    robots: d.robots,
    sentences: d.sentences,
    matchChains: d.matchChains,
    attributes: d.attributes,
    literatureLabels: d.literatureLabels,
    tagProgress: Object.values(d.tagChains).map((c) => ({ itemId: c.itemId, modality: c.modality, participants: c.participants.length, tags: c.tags.filter((t) => !t.removed).length, removed: c.tags.filter((t) => t.removed).length, done: c.done })),
    ratingCounts: { image: d.imageRatingsRaw.length, voice: d.voiceRatingsRaw.length },
    hasFactors: !!d.perceptualFactors,
  };
}));
app.put('/api/settings', h((req) => {
  const d = getDB();
  for (const [k, v] of Object.entries(req.body ?? {})) {
    if (k in d.settings && Number.isFinite(v) && (v as number) >= 1) (d.settings as unknown as Record<string, number>)[k] = Math.round(v as number);
  }
  save();
  return d.settings;
}));
app.put('/api/sentences', h((req) => {
  const s = (req.body?.sentences ?? []).map((x: string) => String(x).trim()).filter(Boolean);
  if (!s.length) throw new Error('at least one sentence required');
  getDB().sentences = s;
  save();
  return s;
}));
const upload = multer({ dest: IMAGE_DIR, limits: { fileSize: 5_000_000 } });
app.post('/api/robots', upload.single('image'), h((req) => {
  const d = getDB();
  const file = req.file;
  if (!file) throw new Error('image required');
  const ext = path.extname(file.originalname).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.svg', '.webp'].includes(ext)) throw new Error('unsupported image type');
  const id = `robot-${Date.now().toString(36)}`;
  fs.renameSync(file.path, path.join(IMAGE_DIR, id + ext));
  const robot = { id, name: String(req.body.name || id), imageUrl: `/media/images/${id}${ext}` };
  d.robots.push(robot);
  d.matchChains[id] = { robotId: id, config: initialConfig(), history: [], iteration: 0, done: false };
  save();
  return robot;
}));

// ---- process 1: match voices to robots ----
app.get('/api/match/next', h((req) => nextTrial(participant(req), req.query.retry === '1')));
app.get('/api/match/trial/:robotId', h((req) => trialFor(String(req.params.robotId), req.query.retry === '1')));
app.post('/api/match/choice', h((req) => {
  const { robotId, iteration, value } = req.body;
  submitChoice(participant(req), robotId, iteration, value);
  return { ok: true };
}));

// ---- processes 2 & 3: label images / voices ----
app.get('/api/tags/:modality/next', h((req) => nextTagTask(modality(req), participant(req))));
app.post('/api/tags/:modality/submit', h((req) => {
  const { itemId, feedback, newTags } = req.body;
  const chain = applyTagSubmission(modality(req), itemId, participant(req), feedback ?? [], newTags ?? []);
  return { participants: chain.participants.length, done: chain.done };
}));
app.get('/api/tags/:modality/chains', h((req) => {
  const m = modality(req);
  return labelItems(m).map((r) => ({ robot: r, chain: getDB().tagChains[`${m}:${r.id}`] ?? null }));
}));

// ---- process 4: select perceptual attributes ----
app.get('/api/attributes/sources', h(() => ({
  imageTags: tagSummary('image'),
  voiceTags: tagSummary('voice'),
  literatureLabels: getDB().literatureLabels,
  attributes: getDB().attributes,
  target: getDB().settings.attributesTarget,
})));
app.put('/api/attributes', h((req) => {
  const list: string[] = [...new Set<string>((req.body?.attributes ?? []).map((a: string) => String(a).trim().toLowerCase()).filter(Boolean))];
  if (!list.length) throw new Error('select at least one attribute');
  getDB().attributes = list;
  save();
  return list;
}));

// ---- processes 5 & 6: rate appearances / voices ----
app.get('/api/ratings/:modality/next', h((req) => nextRatingTask(modality(req), participant(req))));
app.post('/api/ratings/:modality/submit', h((req) => {
  submitRatings(modality(req), participant(req), req.body.itemId, req.body.values ?? {});
  return { ok: true };
}));
app.get('/api/ratings/:modality/table', h((req) => ratingTable(modality(req))));
app.get('/api/ratings/:modality/raw.csv', (req, res) => {
  const d = getDB();
  const raw = modality(req) === 'image' ? d.imageRatingsRaw : d.voiceRatingsRaw;
  res.type('text/csv').send(['participant,item,attribute,value', ...raw.map((r) => `${r.participant},${r.itemId},${r.attribute},${r.value}`)].join('\n'));
});

// ---- process 7: derive perceptual factors ----
app.post('/api/factors', h(() => {
  const d = getDB();
  d.perceptualFactors = factorAnalysis(ratingTable('image'), d.settings.factors);
  save();
  return d.perceptualFactors;
}));
app.get('/api/factors', h(() => getDB().perceptualFactors));

// ---- processes 8 & 9: designer prediction tool ----
app.get('/api/predict/robot/:robotId', h((req) => matchByRobot(String(req.params.robotId))));
app.post('/api/predict/profile', h((req) => {
  const f = getDB().perceptualFactors;
  if (!f) throw new Error('perceptual factors have not been derived yet (process 7)');
  return matchByProfile((req.body?.profile ?? []).map(Number), f);
}));

// ---- static frontend in production ----
const dist = path.resolve('dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/media).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: err.message });
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
