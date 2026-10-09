// Long-running model steps run as jobs so the UI can show progress and errors.
import { randomUUID } from 'node:crypto';
import type { JobStatus } from '../shared/types.js';

const jobs = new Map<string, JobStatus>();

export function startJob<T>(run: (progress: (p: number, msg: string) => void) => Promise<T>): string {
  const id = randomUUID();
  const job: JobStatus = { id, status: 'running', progress: 0, message: 'starting' };
  jobs.set(id, job);
  run((p, msg) => { job.progress = p; job.message = msg; })
    .then((r) => { job.status = 'done'; job.progress = 1; job.result = r; })
    .catch((e) => { job.status = 'error'; job.error = (e as Error).message; console.error(e); });
  return id;
}

export const getJob = (id: string) => jobs.get(id);
