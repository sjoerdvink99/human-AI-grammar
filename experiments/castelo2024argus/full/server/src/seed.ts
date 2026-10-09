/**
 * Records one complete simulated task run as a session, using the real model pipeline.
 * Unlike live mode, the simulated clock waits for the models, so a cycle runs every
 * `--every` seconds of simulated time.
 *
 *   npm run seed -- --seed 7 --error skip_coffee --every 3
 */
import type { InferenceResult, SensorSample } from "../../shared/types.ts";
import { cleanupTemp } from "./model/models.ts";
import { InferencePipeline } from "./pipeline.ts";
import { HeadsetSimulator, type ErrorKind } from "./sim/simulator.ts";
import { saveSession } from "./store.ts";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const seed = Number(arg("seed", String(Date.now() % 10000)));
const error = arg("error", "none") as ErrorKind;
const every = Number(arg("every", "3")) * 1000;

const sim = new HeadsetSimulator(seed, error);
const pipeline = new InferencePipeline(sim.task);
const total = sim.totalDurationSec * 1000;
const samples: { sample: SensorSample; png: Buffer }[] = [];
const inferences: InferenceResult[] = [];
let nextInf = 1000;
for (let t = 0; t < total - 200; t += 200) {
  const { sample, png } = sim.tick(200);
  sample.frameId = String(sample.t);
  samples.push({ sample, png });
  if (sample.t >= nextInf) {
    nextInf += every;
    const clip = [1200, 600, 0].map((dt) => samples.find((s) => s.sample.t >= sample.t - dt)!);
    const r = await pipeline.run(clip);
    inferences.push(r);
    console.log(`[seed ${seed}] t=${(sample.t / 1000).toFixed(1)}s step=${r.taskState.step} objs=${r.objects.length} acts=${r.actions.map((a) => a.action).join("|")} err=${r.taskState.error.detected} fail=${r.failures.length}`);
  }
}
const meta = saveSession(sim.task, samples, inferences, `Simulated run seed ${seed} (${error})`);
console.log("saved", meta);
cleanupTemp();
