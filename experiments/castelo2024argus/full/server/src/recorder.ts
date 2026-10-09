/** Process 2: recording_1 — sensor data and model outputs captured between start and stop. */
import type { InferenceResult, RecordingStatus, SensorSample, SessionMeta, TaskDescription } from "../../shared/types.ts";
import { saveSession } from "./store.ts";

export class Recorder {
  private active = false;
  private startedAt: number | null = null;
  private samples: { sample: SensorSample; png: Buffer }[] = [];
  private inferences: InferenceResult[] = [];

  status(): RecordingStatus {
    return { active: this.active, startedAt: this.startedAt, samples: this.samples.length, inferences: this.inferences.length };
  }

  /** [tool execute] after record_start_1 */
  start(now: number) {
    this.active = true;
    this.startedAt = now;
    this.samples = [];
    this.inferences = [];
  }

  appendSample(sample: SensorSample, png: Buffer) {
    if (this.active) this.samples.push({ sample, png });
  }

  appendInference(r: InferenceResult) {
    if (this.active && this.startedAt !== null && r.t >= this.startedAt) this.inferences.push(r);
  }

  /** [tool execute] after record_stop_1: store the recording into sessions_1 */
  stop(task: TaskDescription, name?: string): SessionMeta | null {
    if (!this.active) return null;
    this.active = false;
    const meta = this.samples.length ? saveSession(task, this.samples, this.inferences, name) : null;
    this.samples = [];
    this.inferences = [];
    this.startedAt = null;
    return meta;
  }
}
