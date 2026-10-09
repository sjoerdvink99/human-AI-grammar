// In-memory application state mirrored to data/state.json, plus a small job runner for long flows.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AppState, Job, SceneGraph } from './types.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(process.cwd(), 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
const STATE_FILE = path.join(DATA_DIR, 'state.json');

export const uid = (p = '') => p + crypto.randomBytes(4).toString('hex');

function load(): AppState {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { graphHistory: [], notes: [], qa: [], ideaRounds: [] };
  }
}

export const state: AppState = load();

export function save() {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}

/** Keep every graph version on disk so earlier versions stay available. */
export function commitGraph(g: SceneGraph) {
  state.graph = g;
  if (!state.graphHistory.includes(g.version)) state.graphHistory.push(g.version);
  fs.mkdirSync(path.join(DATA_DIR, 'graphs'), { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, 'graphs', `r10_${g.version}.json`), JSON.stringify(g));
  save();
}

export function fileUrl(abs: string) {
  return '/files/' + path.relative(DATA_DIR, abs).split(path.sep).join('/');
}

export const jobs = new Map<string, Job>();

export function startJob(kind: string, run: (step: (id: string, detail?: string) => void) => Promise<unknown>): Job {
  const job: Job = { id: uid('job_'), kind, status: 'running', steps: [] };
  jobs.set(job.id, job);
  const step = (id: string, detail?: string) => {
    const prev = job.steps[job.steps.length - 1];
    if (prev && prev.status === 'running') prev.status = 'done';
    job.steps.push({ id, status: 'running', detail, at: new Date().toISOString() });
  };
  run(step)
    .then((r) => {
      job.steps.forEach((s) => s.status === 'running' && (s.status = 'done'));
      job.result = r;
      job.status = 'done';
    })
    .catch((e) => {
      job.steps.forEach((s) => s.status === 'running' && (s.status = 'error'));
      job.error = String(e?.message ?? e);
      job.status = 'error';
      console.error(`[job ${kind}]`, e);
    });
  return job;
}
