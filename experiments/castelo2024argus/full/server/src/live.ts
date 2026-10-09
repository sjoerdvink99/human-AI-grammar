/** Process 1 (live model monitoring) + process 2 (recording) runtime. */
import type { WebSocket } from "ws";
import type { LiveMessage, SensorSample } from "../../shared/types.ts";
import { InferencePipeline } from "./pipeline.ts";
import { MODEL, PROVIDER } from "./model/provider.ts";
import { Recorder } from "./recorder.ts";
import { HeadsetSimulator } from "./sim/simulator.ts";

const FPS = 5;
const RING = 100;

export class LiveRuntime {
  sim = new HeadsetSimulator();
  pipeline = new InferencePipeline(this.sim.task);
  recorder = new Recorder();
  private clients = new Set<WebSocket>();
  private frames = new Map<string, Buffer>();
  private ring: { sample: SensorSample; png: Buffer }[] = [];
  private timer: NodeJS.Timeout | null = null;
  private inferring = false;
  private run = this.sim.run;

  addClient(ws: WebSocket) {
    this.clients.add(ws);
    this.send(ws, { type: "hello", task: this.sim.task, recording: this.recorder.status(), provider: PROVIDER, model: MODEL });
    ws.on("close", () => {
      this.clients.delete(ws);
      this.updateRunning();
    });
    this.updateRunning();
  }

  private get shouldRun() {
    return this.clients.size > 0 || this.recorder.status().active;
  }

  private updateRunning() {
    if (this.shouldRun && !this.timer) {
      this.timer = setInterval(() => this.tick(), 1000 / FPS);
      this.loop();
    } else if (!this.shouldRun && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private send(ws: WebSocket, m: LiveMessage) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  }
  private broadcast(m: LiveMessage) {
    const s = JSON.stringify(m);
    for (const c of this.clients) if (c.readyState === c.OPEN) c.send(s);
  }

  /** sensor_stream_1: one simulated headset sample */
  private tick() {
    const { sample, png } = this.sim.tick(1000 / FPS);
    sample.frameId = String(sample.t);
    this.frames.set(sample.frameId, png);
    this.ring.push({ sample, png });
    if (this.ring.length > RING) {
      const old = this.ring.shift()!;
      this.frames.delete(old.sample.frameId);
    }
    this.recorder.appendSample(sample, png);
    this.broadcast({ type: "sample", sample });
  }

  frame(id: string) {
    return this.frames.get(id);
  }

  /** Model chain runs back-to-back on the latest sample while anyone is watching or recording. */
  private async loop() {
    if (this.inferring) return;
    this.inferring = true;
    try {
      while (this.timer) {
        const latest = this.ring[this.ring.length - 1];
        if (!latest) {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        if (this.sim.run !== this.run) {
          this.run = this.sim.run;
          this.pipeline.reset();
        }
        // a short clip for the action model: frames ~0.6 s apart ending at the latest sample
        const clip = [1200, 600, 0]
          .map((dt) => this.ring.find((r) => r.sample.t >= latest.sample.t - dt))
          .filter((x): x is { sample: SensorSample; png: Buffer } => !!x);
        const result = await this.pipeline.run(clip, (stage) => this.broadcast({ type: "model_busy", stage, t: latest.sample.t }));
        this.recorder.appendInference(result);
        this.broadcast({ type: "inference", result });
        this.broadcast({ type: "recording", status: this.recorder.status() });
        if (result.failures.length === 3) await new Promise((r) => setTimeout(r, 3000));
      }
    } finally {
      this.inferring = false;
    }
  }

  startRecording() {
    this.recorder.start(this.ring[this.ring.length - 1]?.sample.t ?? 0);
    this.updateRunning();
    this.broadcast({ type: "recording", status: this.recorder.status() });
    return this.recorder.status();
  }

  stopRecording(name?: string) {
    const meta = this.recorder.stop(this.sim.task, name);
    this.broadcast({ type: "recording", status: this.recorder.status() });
    if (meta) this.broadcast({ type: "session_saved", meta });
    this.updateRunning();
    return meta;
  }
}
