// JSON-file persistence under data/: videos (training_videos, exemplar_videos, patient_video),
// assessment runs (process 2 state), and confirmed assessments (final_grade).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const VIDEO_DIR = path.join(DATA_DIR, 'videos');
const RUN_DIR = path.join(DATA_DIR, 'runs');
fs.mkdirSync(VIDEO_DIR, { recursive: true });
fs.mkdirSync(RUN_DIR, { recursive: true });

const VIDEOS_FILE = path.join(DATA_DIR, 'videos.json');
const ASSESS_FILE = path.join(DATA_DIR, 'assessments.json');

const readJson = (f, def) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : def);
const writeJson = (f, v) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(v, null, 2)); fs.renameSync(`${f}.tmp`, f); };

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;

// ---- videos -------------------------------------------------------------
export function listVideos(filter = {}) {
  return readJson(VIDEOS_FILE, []).filter((v) => Object.entries(filter).every(([k, val]) => v[k] === val));
}
export function getVideo(id) {
  return listVideos().find((v) => v.id === id) || null;
}
export function saveVideo(video) {
  const all = listVideos();
  const i = all.findIndex((v) => v.id === video.id);
  if (i >= 0) all[i] = video; else all.push(video);
  writeJson(VIDEOS_FILE, all);
  return video;
}
export function deleteVideo(id) {
  writeJson(VIDEOS_FILE, listVideos().filter((v) => v.id !== id));
  fs.rmSync(path.join(VIDEO_DIR, id), { recursive: true, force: true });
}
export function videoDir(id) {
  const d = path.join(VIDEO_DIR, id);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
export function framePaths(video) {
  return video.frames.map((f) => path.join(VIDEO_DIR, video.id, f.file));
}

// ---- runs (process 2 state) ---------------------------------------------
export function saveRun(run) { writeJson(path.join(RUN_DIR, `${run.id}.json`), run); return run; }
export function getRun(id) {
  if (!/^run_[a-f0-9]+$/.test(id)) return null;
  return readJson(path.join(RUN_DIR, `${id}.json`), null);
}
export function listRuns() {
  return fs.readdirSync(RUN_DIR).filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(RUN_DIR, f), null)).filter(Boolean)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---- assessments (final_grade) ------------------------------------------
export function listAssessments() { return readJson(ASSESS_FILE, []); }
export function saveAssessment(a) {
  const all = listAssessments();
  all.push(a);
  writeJson(ASSESS_FILE, all);
  return a;
}
