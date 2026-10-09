// tool_2 — job scheduler.
//   delegate (process 1 & 4): workflow graph r5 + spec r4 → job records r6*, queued for tool_3.
//   execute  (process 3):     job command r16 on a run-tree selection → job status r17.
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import { gaussian, rng } from '../shared/simulate.ts';
import type {
  JobCommand,
  JobRecord,
  JobState,
  RunResultWire,
  ScenarioSpec,
  WorkflowGraph,
} from '../shared/types.ts';

interface Job {
  record: JobRecord;
  spec: ScenarioSpec;
  state: JobState;
  control: SharedArrayBuffer | null;
  worker: Worker | null;
  result: RunResultWire | null;
}

const POOL = Math.max(1, Math.min(4, os.cpus().length - 1));
const jobs = new Map<string, Job>();
const queue: string[] = [];
let running = 0;
let counter = 0;

/** tool_2 delegate: split the workflow's member nodes into job records with sampled parameters. */
export function delegate(spec: ScenarioSpec, workflow: WorkflowGraph): JobRecord[] {
  validateSpec(spec);
  if (workflow.scenarioId !== spec.id) throw new Error('workflow does not belong to spec');
  const memberNodes = workflow.nodes.filter((n) => n.kind === 'member');
  if (memberNodes.length === 0) throw new Error('workflow has no member nodes');
  const records: JobRecord[] = memberNodes.map((n) => {
    const member = n.member ?? 0;
    const seed = hash(`${spec.id}:${member}`);
    const r = rng(seed);
    const u = spec.params.uncertainty;
    // member 0 is the control run (unperturbed); the others sample multiplicative noise
    const f1 = member === 0 ? 1 : Math.max(0, 1 + u * gaussian(r));
    const f2 = member === 0 ? 1 : Math.max(0, 1 + u * gaussian(r));
    return {
      jobId: `${spec.id}-m${member}-${++counter}`,
      scenarioId: spec.id,
      member,
      params: { ...spec.params, inflowRate: spec.params.inflowRate * f1, rainRate: spec.params.rainRate * f2, seed },
    };
  });
  for (const record of records) {
    jobs.set(record.jobId, {
      record,
      spec,
      state: { jobId: record.jobId, scenarioId: spec.id, member: record.member, status: 'queued', progress: 0 },
      control: null,
      worker: null,
      result: null,
    });
    queue.push(record.jobId);
  }
  pump();
  return records;
}

/** tool_2 execute: apply a categorical command to jobs and return their resulting statuses. */
export function executeCommand(jobIds: string[], command: JobCommand): JobState[] {
  for (const id of jobIds) {
    const job = jobs.get(id);
    if (!job) continue;
    const s = job.state.status;
    const flag = job.control ? new Int32Array(job.control) : null;
    switch (command) {
      case 'pause':
        if (s === 'running' && flag) {
          Atomics.store(flag, 0, 1);
          Atomics.notify(flag, 0);
          job.state.status = 'paused';
        } else if (s === 'queued') job.state.status = 'paused';
        break;
      case 'resume':
        if (s === 'paused') {
          if (flag && job.worker) {
            Atomics.store(flag, 0, 0);
            Atomics.notify(flag, 0);
            job.state.status = 'running';
          } else {
            job.state.status = 'queued';
            if (!queue.includes(id)) queue.push(id);
          }
        }
        break;
      case 'cancel':
        if (s === 'running' || (s === 'paused' && job.worker)) {
          Atomics.store(flag!, 0, 2);
          Atomics.notify(flag!, 0);
        } else if (s === 'queued' || s === 'paused') {
          job.state.status = 'cancelled';
          removeFromQueue(id);
        }
        break;
      case 'rerun':
        if (s === 'done' || s === 'cancelled' || s === 'failed') {
          job.result = null;
          job.state = { ...job.state, status: 'queued', progress: 0, error: undefined };
          queue.push(id);
        }
        break;
    }
  }
  pump();
  return jobIds.map((id) => jobs.get(id)?.state).filter((s): s is JobState => !!s);
}

export function listStates(): JobState[] {
  return [...jobs.values()].map((j) => j.state);
}

export function getResult(jobId: string): RunResultWire | null {
  return jobs.get(jobId)?.result ?? null;
}

function pump() {
  while (running < POOL && queue.length > 0) {
    const id = queue.shift()!;
    const job = jobs.get(id);
    if (!job || job.state.status !== 'queued') continue;
    start(job);
  }
}

function start(job: Job) {
  running++;
  const control = new SharedArrayBuffer(4);
  job.control = control;
  job.state.status = 'running';
  job.state.progress = 0;
  const worker = new Worker(new URL('./worker-entry.mjs', import.meta.url), {
    workerData: {
      control,
      input: { N: job.spec.N, heights: job.spec.heights, regions: job.spec.regions, params: job.record.params },
    },
  });
  job.worker = worker;
  let finished = false;
  const finish = (status: JobState['status'], error?: string) => {
    if (finished) return;
    finished = true;
    running--;
    job.worker = null;
    job.control = null;
    job.state.status = status;
    if (error) job.state.error = error;
    worker.terminate();
    pump();
  };
  worker.on('message', (m: any) => {
    if (m.type === 'progress') {
      job.state.progress = m.progress;
      if (job.state.status === 'paused' && Atomics.load(new Int32Array(control), 0) === 0) job.state.status = 'running';
    } else if (m.type === 'paused') job.state.progress = m.progress;
    else if (m.type === 'cancelled') finish('cancelled');
    else if (m.type === 'done') {
      const r = m.result;
      job.result = {
        jobId: job.record.jobId,
        scenarioId: job.record.scenarioId,
        member: job.record.member,
        N: job.spec.N,
        saveEvery: job.record.params.saveEvery,
        area: r.area,
        volume: r.volume,
        maxDepth: r.maxDepth,
        frames: r.frames,
        frameCount: r.frameCount,
      };
      job.state.progress = 1;
      finish('done');
    }
  });
  worker.on('error', (e) => finish('failed', String(e)));
  worker.on('exit', (code) => {
    if (!finished) finish(code === 0 ? 'cancelled' : 'failed', code === 0 ? undefined : `worker exited ${code}`);
  });
}

function removeFromQueue(id: string) {
  const i = queue.indexOf(id);
  if (i >= 0) queue.splice(i, 1);
}

export function validateSpec(spec: ScenarioSpec) {
  const p = spec.params;
  if (!spec.id || !Array.isArray(spec.heights) || spec.heights.length !== spec.N * spec.N)
    throw new Error('invalid spec: heights must have N*N values');
  if (!(p.steps >= 1 && p.steps <= 2000)) throw new Error('steps must be 1..2000');
  if (!(p.saveEvery >= 1 && p.saveEvery <= p.steps)) throw new Error('saveEvery must be 1..steps');
  if (!(p.members >= 1 && p.members <= 64)) throw new Error('members must be 1..64');
  if (!(p.flowRate > 0 && p.flowRate <= 0.25)) throw new Error('flowRate must be in (0, 0.25]');
  for (const k of ['inflowRate', 'rainRate', 'infiltration', 'relief', 'barrierHeight', 'floodThreshold', 'uncertainty', 'pacingMs'] as const)
    if (!(p[k] >= 0)) throw new Error(`${k} must be ≥ 0`);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
