import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import { STEPS, createRun, execute } from './pipeline.js';
import { CMAS_ACTIONS, FEATURE_NAMES, isValidAction, isValidGrade } from '../shared/cmas.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.static(path.join(ROOT, 'public')));
app.use('/shared', express.static(path.join(ROOT, 'shared')));

const json = express.json({ limit: '60mb' });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));
const notFound = (res) => res.status(404).json({ error: 'not found' });

app.get('/api/config', (req, res) => res.json({ actions: CMAS_ACTIONS, steps: STEPS, features: FEATURE_NAMES }));

// ---- videos: training_videos (process 1) and patient_video (process 2)
app.get('/api/videos', (req, res) => {
  const filter = {};
  if (req.query.kind) filter.kind = req.query.kind;
  if (req.query.action) filter.action = req.query.action;
  res.json(store.listVideos(filter));
});

app.post('/api/videos', json, wrap((req, res) => {
  const { name, kind, action, grade, duration, width, height, mime, frames } = req.body;
  if (!['training', 'patient'].includes(kind)) throw new Error('kind must be training or patient');
  if (!isValidAction(action)) throw new Error('unknown CMAS action');
  if (kind === 'training' && !isValidGrade(action, grade)) throw new Error('training videos need a valid grade');
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > 16) throw new Error('2–16 frames required');
  const id = store.newId('vid');
  const dir = store.videoDir(id);
  const metaFrames = frames.map((f, i) => {
    const m = /^data:image\/jpeg;base64,(.+)$/.exec(f.data || '');
    if (!m) throw new Error('frames must be JPEG data URLs');
    const file = `frame_${i}.jpg`;
    fs.writeFileSync(path.join(dir, file), Buffer.from(m[1], 'base64'));
    return { t: Number(f.t) || 0, file };
  });
  const video = store.saveVideo({
    id, name: String(name || id), kind, action,
    grade: kind === 'training' ? grade : null,
    exemplar: false,
    duration: Number(duration) || 1, width: Number(width) || 640, height: Number(height) || 360,
    mime: String(mime || 'video/mp4'), file: null, frames: metaFrames,
    createdAt: new Date().toISOString(),
  });
  res.json(video);
}));

app.put('/api/videos/:id/file', express.raw({ type: '*/*', limit: '1gb' }), wrap((req, res) => {
  const video = store.getVideo(req.params.id);
  if (!video) return notFound(res);
  const file = 'video.bin';
  fs.writeFileSync(path.join(store.videoDir(video.id), file), req.body);
  res.json(store.saveVideo({ ...video, file }));
}));

app.get('/api/videos/:id/file', (req, res) => {
  const video = store.getVideo(req.params.id);
  if (!video?.file) return notFound(res);
  res.type(video.mime).sendFile(path.join(store.VIDEO_DIR, video.id, video.file));
});

app.get('/api/videos/:id/frames/:i', (req, res) => {
  const video = store.getVideo(req.params.id);
  const f = video?.frames[Number(req.params.i)];
  if (!f) return notFound(res);
  res.sendFile(path.join(store.VIDEO_DIR, video.id, f.file));
});

// human_1 select: toggle a training video as a reference exemplar (and fix its metadata)
app.patch('/api/videos/:id', json, wrap((req, res) => {
  const video = store.getVideo(req.params.id);
  if (!video) return notFound(res);
  const next = { ...video };
  if ('name' in req.body) next.name = String(req.body.name);
  if ('action' in req.body) {
    if (!isValidAction(req.body.action)) throw new Error('unknown CMAS action');
    if (req.body.action !== video.action) next.features = null;
    next.action = req.body.action;
  }
  if ('grade' in req.body) next.grade = req.body.grade;
  if (next.kind === 'training' && !isValidGrade(next.action, next.grade)) throw new Error('invalid grade for action');
  if ('exemplar' in req.body) {
    if (next.kind !== 'training') throw new Error('only training videos can be exemplars');
    next.exemplar = Boolean(req.body.exemplar);
  }
  res.json(store.saveVideo(next));
}));

app.delete('/api/videos/:id', (req, res) => { store.deleteVideo(req.params.id); res.json({ ok: true }); });

// ---- process 2 runs
const withVideo = (run) => ({ ...run, video: store.getVideo(run.input.patient_video) });

app.get('/api/runs', (req, res) => res.json(store.listRuns().map(withVideo)));
app.get('/api/runs/:id', (req, res) => {
  const run = store.getRun(req.params.id);
  return run ? res.json(withVideo(run)) : notFound(res);
});

app.post('/api/runs', json, wrap((req, res) => {
  const { patient_video, cmas_action, clinician } = req.body;
  const video = store.getVideo(patient_video);
  if (!video || video.kind !== 'patient') throw new Error('upload a patient video first');
  if (!isValidAction(cmas_action)) throw new Error('unknown CMAS action');
  const run = createRun({ patient_video, cmas_action, clinician });
  execute(run.id).catch((e) => console.error(e));
  res.json(withVideo(run));
}));

app.post('/api/runs/:id/rerun', json, wrap((req, res) => {
  const run = store.getRun(req.params.id);
  if (!run) return notFound(res);
  if (run.status === 'running') throw new Error('already running');
  execute(run.id, req.body.from).catch((e) => console.error(e));
  res.json({ ok: true });
}));

// ---- human_2 evaluate → final_grade
app.get('/api/assessments', (req, res) => res.json(store.listAssessments()));
app.post('/api/assessments', json, wrap((req, res) => {
  const { runId, grade, note, clinician } = req.body;
  const run = store.getRun(runId);
  if (!run) return notFound(res);
  if (run.status !== 'review' && run.status !== 'confirmed') throw new Error('the assessment is not ready for review');
  if (!isValidGrade(run.input.cmas_action, grade)) throw new Error('invalid grade');
  const final_grade = {
    runId, grade, note: String(note || ''), clinician: String(clinician || run.input.clinician || ''),
    action: run.input.cmas_action, patientVideo: run.input.patient_video,
    machineGrade: run.state.machine_grade.grade,
    agreesWithMachine: grade === run.state.machine_grade.grade,
    confirmedAt: new Date().toISOString(),
  };
  store.saveAssessment(final_grade);
  run.state.final_grade = final_grade;
  run.status = 'confirmed';
  run.steps.find((s) => s.key === 'human_2_evaluate').status = 'done';
  store.saveRun(run);
  res.json(final_grade);
}));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
