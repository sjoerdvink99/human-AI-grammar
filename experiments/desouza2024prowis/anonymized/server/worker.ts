// tool_3 execute — runs one delegated job (r6) and returns its numeric results (r8).
// Control flag (shared Int32Array): 0 = run, 1 = pause, 2 = cancel.
import { parentPort, workerData } from 'node:worker_threads';
import { simulate, type SimInput } from '../shared/simulate.ts';

const { input, control } = workerData as { input: SimInput; control: SharedArrayBuffer };
const flag = new Int32Array(control);
const pacing = input.params.pacingMs;

const out = simulate(input, (step, total) => {
  if (pacing > 0) Atomics.wait(flag, 0, 0, pacing); // simulated compute cost; wakes early on command
  while (Atomics.load(flag, 0) === 1) {
    parentPort!.postMessage({ type: 'paused', progress: step / total });
    Atomics.wait(flag, 0, 1); // sleep until resumed or cancelled
  }
  if (Atomics.load(flag, 0) === 2) return false;
  if (step % 5 === 0 || step === total) parentPort!.postMessage({ type: 'progress', progress: step / total });
});

if (out === null) parentPort!.postMessage({ type: 'cancelled' });
else {
  const frames = out.frames;
  parentPort!.postMessage(
    { type: 'done', result: { ...out, frames: Buffer.from(frames.buffer, frames.byteOffset, frames.byteLength).toString('base64') } },
  );
}
