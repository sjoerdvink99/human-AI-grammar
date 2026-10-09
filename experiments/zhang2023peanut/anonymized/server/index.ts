import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Annotation, AudioClip, Frame, Project, Proposal, Segment } from '../shared/types';
import { DEFAULT_LABEL_SCHEMA, DEFAULT_SCORER } from '../shared/types';
import {
  buildTrainingExamples, calibrate, checkConsistency, clampBox, expandTracks, filterByThreshold,
  intervalsToSegments, propagateAnnotation, selectValidIntervals, trainScorer, uid, validateSegment,
} from '../shared/tools';
import { assignLabels, detectRegions, newProposalId, scoreProposals } from './models';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });

// ---------- persistence: one JSON file per project ----------
const projectDir = (id: string) => path.join(DATA, id.replace(/[^a-z0-9_]/gi, ''));
const projectFile = (id: string) => path.join(projectDir(id), 'project.json');
function load(id: string): Project | null {
  try { return JSON.parse(fs.readFileSync(projectFile(id), 'utf8')); } catch { return null; }
}
function save(p: Project) {
  fs.mkdirSync(projectDir(p.id), { recursive: true });
  const tmp = projectFile(p.id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(p));
  fs.renameSync(tmp, projectFile(p.id));
}

const app = express();
app.use(express.json({ limit: '200mb' }));
app.use('/data', express.static(DATA));

type Req = express.Request<{ id: string; aid?: string }>;
function withProject(fn: (p: Project, req: Req, res: express.Response) => unknown) {
  return async (req: Req, res: express.Response) => {
    const p = load(req.params.id);
    if (!p) return res.status(404).json({ error: 'project not found' });
    try { await fn(p, req, res); } catch (e: any) {
      console.error(e);
      res.status(500).json({ error: e?.message ?? String(e) });
    }
  };
}
const period = (p: Project) => 1 / p.fps;

app.get('/api/projects', (_req, res) => {
  const list = fs.readdirSync(DATA).map((d) => load(d)).filter(Boolean) as Project[];
  res.json(list.map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, frames: p.frames.length, annotations: p.annotations.length }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
});

// r1 is registered; frames/clips follow from the decompose tool
app.post('/api/projects', (req, res) => {
  const { name, duration, fps, width, height } = req.body ?? {};
  if (!(duration > 0 && fps > 0)) return res.status(400).json({ error: 'duration and fps required' });
  const p: Project = {
    id: uid('p_'), name: String(name || 'Untitled video'), createdAt: new Date().toISOString(),
    duration, fps, width, height, labelSchema: [...DEFAULT_LABEL_SCHEMA], threshold: 0.5,
    frames: [], clips: [], proposals: {}, annotations: [], segments: [], scorer: { ...DEFAULT_SCORER },
  };
  save(p);
  res.json(p);
});

app.get('/api/projects/:id', withProject((p, _q, res) => res.json(p)));

app.delete('/api/projects/:id', withProject((p, _q, res) => {
  fs.rmSync(projectDir(p.id), { recursive: true, force: true });
  res.json({ ok: true });
}));

app.patch('/api/projects/:id', withProject((p, req, res) => {
  const { labelSchema, threshold, name } = req.body ?? {};
  if (Array.isArray(labelSchema)) {
    const clean = [...new Set(labelSchema.map((s: unknown) => String(s).trim()).filter(Boolean))];
    if (!clean.length) return res.status(400).json({ error: 'label schema cannot be empty' });
    p.labelSchema = clean;
  }
  if (typeof threshold === 'number') p.threshold = Math.max(0, Math.min(1, threshold));
  if (typeof name === 'string' && name.trim()) p.name = name.trim();
  save(p);
  res.json(p);
}));

// ---------- process 1: [tool decompose] output upload (r2*, r3*) ----------
app.post('/api/projects/:id/media', withProject((p, req, res) => {
  const { frames = [], clips = [] } = req.body as {
    frames: (Omit<Frame, 'url'> & { jpeg: string })[]; clips: (Omit<AudioClip, 'url'> & { wav: string })[];
  };
  const dir = projectDir(p.id);
  fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'audio'), { recursive: true });
  for (const f of frames) {
    const name = `${String(f.index).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(dir, 'frames', name), Buffer.from(f.jpeg, 'base64'));
    p.frames = p.frames.filter((x) => x.index !== f.index);
    p.frames.push({ index: f.index, time: f.time, signature: f.signature, url: `/data/${p.id}/frames/${name}` });
  }
  for (const c of clips) {
    const name = `${String(c.index).padStart(5, '0')}.wav`;
    fs.writeFileSync(path.join(dir, 'audio', name), Buffer.from(c.wav, 'base64'));
    p.clips = p.clips.filter((x) => x.index !== c.index);
    p.clips.push({ index: c.index, start: c.start, end: c.end, features: c.features, url: `/data/${p.id}/audio/${name}` });
  }
  p.frames.sort((a, b) => a.index - b.index);
  p.clips.sort((a, b) => a.index - b.index);
  save(p);
  res.json({ frames: p.frames.length, clips: p.clips.length });
}));

function keyframe(p: Project, frameIndex: number) {
  const frame = p.frames.find((f) => f.index === frameIndex);
  if (!frame) throw new Error('frame not found');
  const clip = p.clips.find((c) => c.index === frameIndex);
  const framePath = path.join(projectDir(p.id), 'frames', path.basename(frame.url));
  return { frame, clip, framePath };
}

// ---------- process 1: [model_1 extract] r4 + r5 -> r6* + r7* ----------
app.post('/api/projects/:id/frames/:aid/extract', withProject(async (p, req, res) => {
  const fi = Number(req.params.aid);
  const { frame, clip, framePath } = keyframe(p, fi);
  const regions = await detectRegions(frame, framePath, clip);
  const proposals: Proposal[] = regions.map((r) => ({ id: newProposalId(), frameIndex: fi, ...r }));
  const fresh = load(p.id)!; // avoid clobbering edits made while the model ran
  fresh.proposals[fi] = proposals;
  save(fresh);
  res.json(proposals);
}));

// ---------- process 1: [model_2 assign] -> r8* ----------
app.post('/api/projects/:id/frames/:aid/assign', withProject(async (p, req, res) => {
  const fi = Number(req.params.aid);
  const { clip, framePath } = keyframe(p, fi);
  const props = p.proposals[fi] ?? [];
  const labels = await assignLabels(framePath, clip, props, p.labelSchema);
  const fresh = load(p.id)!;
  fresh.proposals[fi] = props.map((pr, i) => ({ ...pr, label: labels[i] }));
  save(fresh);
  res.json(fresh.proposals[fi]);
}));

// ---------- process 1: [model_3 evaluate] -> r9*, then [tool select] -> r10* ----------
app.post('/api/projects/:id/frames/:aid/evaluate', withProject(async (p, req, res) => {
  const fi = Number(req.params.aid);
  const { clip, framePath } = keyframe(p, fi);
  const props = p.proposals[fi] ?? [];
  const scores = await scoreProposals(framePath, clip, props, p.scorer);
  const fresh = load(p.id)!;
  fresh.proposals[fi] = props.map((pr, i) => ({ ...pr, rawScore: scores[i].raw, score: scores[i].score, rationale: scores[i].rationale }));
  save(fresh);
  res.json({ proposals: fresh.proposals[fi], suggestions: filterByThreshold(fresh.proposals[fi], fresh.threshold) });
}));

// ---------- processes 1 & 2: [tool compose] r13 -> r14* ----------
app.post('/api/projects/:id/annotations', withProject((p, req, res) => {
  const a = req.body as Partial<Annotation>;
  const frame = p.frames.find((f) => f.index === a.frameIndex);
  if (!frame || !a.box || !a.label) return res.status(400).json({ error: 'frameIndex, box and label required' });
  if (!p.labelSchema.includes(a.label)) return res.status(400).json({ error: 'label not in schema' });
  const ann: Annotation = {
    id: uid('ann_'), trackId: a.trackId || uid('trk_'), frameIndex: frame.index, time: frame.time,
    box: clampBox(a.box), label: a.label, source: a.source === 'suggestion' ? 'suggestion' : 'manual',
    proposalId: a.proposalId, createdAt: new Date().toISOString(),
  };
  // one keyframe per track per frame
  p.annotations = p.annotations.filter((x) => !(x.trackId === ann.trackId && x.frameIndex === ann.frameIndex));
  p.annotations.push(ann);
  save(p);
  res.json(ann);
}));

app.delete('/api/projects/:id/annotations/:aid', withProject((p, req, res) => {
  p.annotations = p.annotations.filter((a) => a.id !== req.params.aid);
  save(p);
  res.json({ ok: true });
}));

// ---------- process 3: expand -> evaluate -> select -> expand (all tool steps) ----------
app.post('/api/projects/:id/build-segments', withProject((p, req, res) => {
  const maxGap = Number(req.body?.maxGap ?? 5);
  const expanded = expandTracks(p.annotations, p.frames, maxGap); // r17*
  const report = checkConsistency(p.annotations, maxGap); // r18
  const intervals = selectValidIntervals(p.annotations, report, period(p)); // r19
  const segments = intervalsToSegments(intervals, p.annotations, p.duration); // r20*
  p.segments = [...p.segments.filter((s) => s.source !== 'tracks'), ...segments];
  save(p);
  res.json({ expandedCount: expanded.length, interpolatedCount: expanded.filter((e) => e.interpolated).length, report, intervals, segments: p.segments });
}));

// ---------- process 4: [tool expand] r13 -> r21 ----------
app.post('/api/projects/:id/propagate', withProject((p, req, res) => {
  const a = p.annotations.find((x) => x.id === req.body?.annotationId);
  if (!a) return res.status(404).json({ error: 'annotation not found' });
  const seg = propagateAnnotation(a, p.frames, p.clips, period(p), {
    shotThreshold: Number(req.body?.shotThreshold ?? 0.12),
    stopAtSilence: !!req.body?.stopAtSilence,
    maxSeconds: Number(req.body?.maxSeconds ?? 30),
  });
  seg.end = Math.min(seg.end, p.duration);
  res.json(seg);
}));

// ---------- process 4: [tool compose] r21 + r22=accept -> r20* ----------
app.post('/api/projects/:id/segments', withProject((p, req, res) => {
  const seg = req.body as Segment;
  const err = validateSegment(seg, p.duration, p.labelSchema);
  if (err) return res.status(400).json({ error: err });
  // an accepted segment absorbs same-track segments it fully covers
  const covered = (s: Segment) => s.trackId === seg.trackId && s.start >= seg.start && s.end <= seg.end;
  p.segments = [...p.segments.filter((s) => s.id !== seg.id && !covered(s)), { ...seg, id: seg.id || uid('seg_') }];
  save(p);
  res.json(p.segments);
}));

// ---------- processes 5 & 6: [human modify] r20 -> r20_2 / r20_3 ----------
app.put('/api/projects/:id/segments', withProject((p, req, res) => {
  const segs = req.body as Segment[];
  if (!Array.isArray(segs)) return res.status(400).json({ error: 'array of segments required' });
  for (const s of segs) {
    const err = validateSegment(s, p.duration, p.labelSchema);
    if (err) return res.status(400).json({ error: `${err} (${s.label} ${s.start.toFixed(2)}–${s.end.toFixed(2)})` });
  }
  p.segments = segs;
  save(p);
  res.json(p.segments);
}));

// ---------- process 7: [model_3 train] r14* + r2* + r3* -> r26 ----------
app.post('/api/projects/:id/train', withProject((p, _req, res) => {
  const examples = buildTrainingExamples(p.proposals, p.annotations);
  if (examples.length < 2) return res.status(400).json({ error: 'Need at least 2 scored proposals on annotated frames to train.' });
  p.scorer = trainScorer(examples);
  // re-score stored proposals with the new weights so suggestions reflect the trained model
  for (const list of Object.values(p.proposals))
    for (const pr of list) if (pr.rawScore != null) pr.score = calibrate(pr.rawScore, pr.label, p.scorer);
  save(p);
  res.json({ scorer: p.scorer, positives: examples.filter((e) => e.y).length, negatives: examples.filter((e) => !e.y).length });
}));

app.get('/api/projects/:id/export', withProject((p, _q, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="${p.name.replace(/[^a-z0-9]+/gi, '_')}_annotations.json"`);
  res.json({ video: { name: p.name, duration: p.duration, fps: p.fps, width: p.width, height: p.height },
    labelSchema: p.labelSchema, annotations: p.annotations, segments: p.segments, scorer: p.scorer });
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
