// Long-running process runs, with per-transformation status for loading states in the UI.
import { newId } from './tools/store.js';

const jobs = new Map();

export function createJob(kind, plan) {
  const job = { id: newId('job'), kind, status: 'running', steps: plan.map(([actor, output]) => ({ actor, output, status: 'pending', detail: '' })), data: {}, error: null };
  jobs.set(job.id, job);
  return job;
}

export const getJob = (id) => jobs.get(id);

/** Run one transformation of a process, recording its status. */
export async function step(job, index, fn) {
  const s = job.steps[index];
  s.status = 'running';
  const started = Date.now();
  try {
    const r = await fn((detail) => { s.detail = detail; });
    s.status = 'done';
    s.ms = Date.now() - started;
    return r;
  } catch (e) {
    s.status = 'error';
    s.detail = e.message;
    throw e;
  }
}

export function skip(job, index, why) { Object.assign(job.steps[index], { status: 'skipped', detail: why }); }

export function run(job, fn) {
  fn(job).then(
    (result) => { job.result = result; job.status = 'done'; },
    (e) => { console.error(e); job.error = e.message; job.status = 'error'; },
  );
  return job;
}
