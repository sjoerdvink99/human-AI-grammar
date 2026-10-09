/** Process 1 model chain: model_1 extract -> model_2 assign -> model_3 assign. */
import type { ActionDetection, InferenceResult, ObjectDetection, SensorSample, TaskDescription, TaskState } from "../../shared/types.ts";
import { detectObjects, predictTaskState, recognizeActions, type StepHistoryEntry } from "./model/models.ts";
import { MODEL, PROVIDER } from "./model/provider.ts";

export type Stage = "model_1" | "model_2" | "model_3" | "idle";

export class InferencePipeline {
  history: StepHistoryEntry[] = [];
  prior: TaskState | null = null;
  constructor(private task: TaskDescription) {}

  reset() {
    this.history = [];
    this.prior = null;
  }

  async run(
    clip: { sample: SensorSample; png: Buffer }[],
    onStage: (s: Stage) => void = () => {},
  ): Promise<InferenceResult> {
    const { sample, png } = clip[clip.length - 1];
    const failures: string[] = [];
    const latencyMs = { model_1: 0, model_2: 0, model_3: 0 };

    let t0 = Date.now();
    onStage("model_1");
    let objects: ObjectDetection[] = [];
    try {
      objects = await detectObjects(this.task, sample, png);
    } catch (e) {
      failures.push(String((e as Error).message));
    }
    latencyMs.model_1 = Date.now() - t0;

    t0 = Date.now();
    onStage("model_2");
    let actions: ActionDetection[] = [];
    try {
      actions = await recognizeActions(this.task, clip, objects);
    } catch (e) {
      failures.push(String((e as Error).message));
    }
    latencyMs.model_2 = Date.now() - t0;

    t0 = Date.now();
    onStage("model_3");
    let taskState: TaskState = this.prior ?? {
      step: -1,
      stepConfidences: this.task.steps.map(() => 1 / this.task.steps.length),
      error: { detected: false, message: null },
      reasoning: "no prediction yet",
    };
    try {
      taskState = await predictTaskState(this.task, objects, actions, this.history.slice(-8), this.prior);
      this.prior = taskState;
    } catch (e) {
      failures.push(String((e as Error).message));
    }
    latencyMs.model_3 = Date.now() - t0;
    onStage("idle");

    this.history.push({
      t: sample.t,
      step: taskState.step,
      actions: actions.map((a) => a.action),
      objects: objects.filter((o) => o.confidence >= 0.4).map((o) => o.label),
    });
    if (this.history.length > 30) this.history.shift();

    return { t: sample.t, frameId: sample.frameId, objects, actions, taskState, latencyMs, provider: `${PROVIDER}:${MODEL}`, failures };
  }
}
