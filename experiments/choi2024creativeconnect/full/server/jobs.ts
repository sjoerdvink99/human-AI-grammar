// Asynchronous jobs with per-step progress, so the client can show loading states for each
// transformation in a process.
import { randomUUID } from 'node:crypto';
import type { Job } from '../shared/types.ts';

const jobs = new Map<string, Job>();

export type StepTracker = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

export function startJob<T>(stepNames: [string, string][], run: (track: StepTracker) => Promise<T>): Job<T> {
  const job: Job<T> = {
    id: randomUUID(),
    status: 'running',
    steps: stepNames.map(([name, label]) => ({ name, label, status: 'pending' })),
  };
  jobs.set(job.id, job as Job);
  const track: StepTracker = async (name, fn) => {
    const steps = job.steps.filter((s) => s.name === name);
    steps.forEach((s) => (s.status = 'running'));
    try {
      const r = await fn();
      steps.forEach((s) => (s.status = 'done'));
      return r;
    } catch (e) {
      steps.forEach((s) => (s.status = 'error'));
      throw e;
    }
  };
  run(track)
    .then((result) => {
      job.result = result;
      job.status = 'done';
    })
    .catch((e) => {
      job.error = (e as Error).message;
      job.status = 'error';
    });
  setTimeout(() => jobs.delete(job.id), 60 * 60 * 1000);
  return job;
}

export function getJob(id: string) {
  return jobs.get(id);
}
