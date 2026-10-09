// Client for the optimizer worker: the single entry point for the design's stochastic [tool …] steps.
import type { Curve, Preference, Settings } from '../types';

type GenerateArgs = { settings: Settings; preferences: Preference[]; seed: number };
type ModifyArgs = GenerateArgs & { previous: Curve; preserveWeight: number; start?: Curve };
type IdeateArgs = { settings: Settings; seed: number };

export type WorkerRequest =
  | { id: number; op: 'generate'; args: GenerateArgs }
  | { id: number; op: 'modify'; args: ModifyArgs }
  | { id: number; op: 'ideate'; args: IdeateArgs };

export type WorkerResponse =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'done'; curves: Curve[] }
  | { id: number; type: 'error'; error: string };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (c: Curve[]) => void; reject: (e: Error) => void; progress?: (f: number) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./optimizer.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const m = ev.data;
      const p = pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') p.progress?.(m.progress);
      else {
        pending.delete(m.id);
        if (m.type === 'done') p.resolve(m.curves);
        else p.reject(new Error(m.error));
      }
    };
  }
  return worker;
}

function run(req: Omit<WorkerRequest, 'id'>, progress?: (f: number) => void): Promise<Curve[]> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, progress });
    getWorker().postMessage({ ...req, id } as WorkerRequest);
  });
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** P1 [tool generate] */
export const toolGenerate = (args: GenerateArgs, progress?: (f: number) => void) =>
  run({ op: 'generate', args }, progress).then((c) => c[0]);

/** P2 / P4 / P5 [tool modify] */
export const toolModify = (args: ModifyArgs, progress?: (f: number) => void) =>
  run({ op: 'modify', args }, progress).then((c) => c[0]);

/** P3 [tool generate] */
export const toolIdeate = (args: IdeateArgs, progress?: (f: number) => void) => run({ op: 'ideate', args }, progress);
