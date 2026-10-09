/// <reference lib="webworker" />
// Runs the annealer off the main thread.
import { generateFromPreferences, ideate, reoptimize } from './optimizer';
import type { WorkerRequest, WorkerResponse } from './tool';

const post = (m: WorkerResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  const onProgress = (f: number) => post({ id: req.id, type: 'progress', progress: f });
  try {
    if (req.op === 'generate') {
      post({ id: req.id, type: 'done', curves: [generateFromPreferences({ ...req.args, onProgress })] });
    } else if (req.op === 'modify') {
      post({ id: req.id, type: 'done', curves: [reoptimize({ ...req.args, onProgress })] });
    } else {
      post({ id: req.id, type: 'done', curves: ideate({ ...req.args, onProgress }) });
    }
  } catch (e) {
    post({ id: req.id, type: 'error', error: String(e) });
  }
};
