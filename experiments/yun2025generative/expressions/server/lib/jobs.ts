// Background jobs so the UI can show progress for generative (~) steps.
import type { Job } from '../../shared/types.ts';
import { newId } from './db.ts';

const jobs = new Map<string, Job>();

export function startJob<T>(kind: string, run: (log: (msg: string) => void) => Promise<T>): Job<T> {
  const job: Job<T> = { id: newId(), kind, status: 'running', log: [] };
  jobs.set(job.id, job);
  const log = (msg: string) => {
    job.log.push(msg);
  };
  run(log)
    .then((result) => {
      job.result = result;
      job.status = 'done';
    })
    .catch((e: unknown) => {
      job.error = e instanceof Error ? e.message : String(e);
      job.status = 'error';
    });
  return job;
}

export const getJob = (id: string) => jobs.get(id);
