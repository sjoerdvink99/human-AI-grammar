// Process 1: the three perception models.
//   [model_1 extract]  task_description + sensor_stream                    -> object_detections*
//   [model_2 assign]   task_description + sensor_stream + objects          -> action_detections*
//   [model_3 assign]   task_description + sensor_stream + objects + actions -> task_state
import { EventEmitter } from "node:events";
import { callModel } from "./model.ts";
import type { LiveFrame, SensorStream } from "./simulator.ts";
import { DEFAULT_TASK } from "./simulator.ts";
import {
  ActionDetectionsSchema,
  ObjectDetectionsSchema,
  TaskStateSchema,
  type ActionDetection,
  type ObjectDetection,
  type PerceptionEntry,
  type TaskState,
} from "../shared/types.ts";
import { parseSteps } from "../shared/tools.ts";

export { parseSteps };

const OBJECTS_JSON_SCHEMA = {
  type: "object",
  properties: {
    objects: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          confidence: { type: "number" },
          bbox: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 },
        },
        required: ["label", "confidence", "bbox"],
      },
    },
  },
  required: ["objects"],
};

const ACTIONS_JSON_SCHEMA = {
  type: "object",
  properties: {
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: { verb: { type: "string" }, noun: { type: "string" }, confidence: { type: "number" } },
        required: ["verb", "noun", "confidence"],
      },
    },
  },
  required: ["actions"],
};

const TASK_STATE_JSON_SCHEMA = {
  type: "object",
  properties: {
    currentStep: { type: "integer", description: "1-based index of the step being worked on; 0 if not started" },
    stepText: { type: "string" },
    completedSteps: { type: "array", items: { type: "integer" } },
    status: { type: "string", enum: ["not_started", "in_progress", "completed", "error"] },
    error: { type: ["string", "null"] },
    confidence: { type: "number" },
  },
  required: ["currentStep", "stepText", "completedSteps", "status", "error", "confidence"],
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export async function extractObjects(task: string, frame: LiveFrame): Promise<ObjectDetection[]> {
  const out = await callModel({
    role: "model_1",
    system:
      "You are an open-vocabulary object detector inside an egocentric (head-mounted camera) task-assistance system. " +
      "You look at one video frame and return every task-relevant physical object you can see, plus the wearer's hand. " +
      "Use short lowercase singular nouns as labels (e.g. 'mug', 'kettle', 'hand'). Bounding boxes are [x, y, width, height] " +
      "normalised to 0..1 with the origin at the top-left of the frame. Confidence is your probability that the label is correct.",
    prompt: `Task the wearer is performing:\n${task}\n\nDetect the objects in the frame. Return at most 12 objects.`,
    images: [frame.file],
    jsonSchema: OBJECTS_JSON_SCHEMA,
    validate: ObjectDetectionsSchema,
  });
  return out.objects.map((o) => {
    const [x, y, w, h] = o.bbox.map(clamp01);
    return { label: o.label.toLowerCase().trim(), confidence: clamp01(o.confidence), bbox: [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)] };
  });
}

export async function assignActions(task: string, frame: LiveFrame, earlier: LiveFrame | undefined, objects: ObjectDetection[]): Promise<ActionDetection[]> {
  const out = await callModel({
    role: "model_2",
    system:
      "You are an egocentric action recognition model. Given a short clip (an earlier frame and the current frame) " +
      "from a head-mounted camera and the objects detected in the current frame, assign the action(s) the wearer is " +
      "performing right now as verb–noun pairs (e.g. verb 'pour', noun 'water'). Return 1 to 3 candidates, most likely first, " +
      "with calibrated confidences. If the hand is idle, use verb 'idle' and noun 'hand'.",
    prompt:
      `Task:\n${task}\n\nObjects detected in the current frame:\n${objects.map((o) => `- ${o.label} (${o.confidence.toFixed(2)}) at ${o.bbox.map((v) => v.toFixed(2)).join(",")}`).join("\n") || "(none)"}\n\n` +
      (earlier ? "Image 1 is ~2 seconds earlier, image 2 is the current frame." : "Image 1 is the current frame."),
    images: earlier ? [earlier.file, frame.file] : [frame.file],
    jsonSchema: ACTIONS_JSON_SCHEMA,
    validate: ActionDetectionsSchema,
  });
  return out.actions.map((a) => {
    const verb = a.verb.toLowerCase().trim();
    const noun = a.noun.toLowerCase().trim();
    return { verb, noun, label: `${verb} ${noun}`, confidence: clamp01(a.confidence) };
  });
}

export async function assignTaskState(
  task: string,
  frame: LiveFrame,
  objects: ObjectDetection[],
  actions: ActionDetection[],
  actionHistory: { t: number; actions: ActionDetection[] }[],
): Promise<TaskState> {
  const steps = parseSteps(task);
  const out = await callModel({
    role: "model_3",
    system:
      "You are a task-state reasoning model in an AR task assistant. From the task's step list, the current frame, the " +
      "objects detected, the current actions and the recent action history, decide which step the wearer is on, which steps " +
      "are already completed, and whether they made an error (wrong order, skipped step, wrong object). Steps are 1-based.",
    prompt:
      `Task:\n${task}\n\nObjects now: ${objects.map((o) => o.label).join(", ") || "(none)"}\n` +
      `Actions now: ${actions.map((a) => `${a.label} (${a.confidence.toFixed(2)})`).join(", ") || "(none)"}\n` +
      `Recent action history (oldest first):\n${actionHistory.map((h) => `t=${h.t.toFixed(1)}s: ${h.actions.map((a) => a.label).join(", ")}`).join("\n") || "(none)"}`,
    images: [frame.file],
    jsonSchema: TASK_STATE_JSON_SCHEMA,
    validate: TaskStateSchema,
  });
  // enforce the constraint where task_state is produced: steps must exist in the task
  const n = steps.length || Number.MAX_SAFE_INTEGER;
  const currentStep = Math.min(out.currentStep, n);
  return {
    ...out,
    currentStep,
    stepText: steps[currentStep - 1] ?? out.stepText,
    completedSteps: [...new Set(out.completedSteps.filter((s) => s >= 1 && s <= n))].sort((a, b) => a - b),
    confidence: clamp01(out.confidence),
  };
}

/** Runs the three models in a continuous loop over the latest frame. */
export class Perception extends EventEmitter {
  taskDescription = DEFAULT_TASK;
  enabled = false;
  busy = false;
  history: PerceptionEntry[] = [];
  constructor(private stream: SensorStream) {
    super();
  }
  setEnabled(on: boolean) {
    this.enabled = on;
    if (on && !this.busy) void this.loop();
  }
  private async loop() {
    this.busy = true;
    while (this.enabled) {
      const frame = this.stream.latest();
      const last = this.history[this.history.length - 1];
      if (!frame || (last && last.frameSeq === frame.seq)) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      const entry = await this.cycle(frame);
      this.history.push(entry);
      if (this.history.length > 60) this.history.shift();
      this.emit("entry", entry);
    }
    this.busy = false;
  }
  async cycle(frame: LiveFrame): Promise<PerceptionEntry> {
    const task = this.taskDescription;
    const errors: string[] = [];
    const latencyMs = { objects: 0, actions: 0, taskState: 0 };
    this.emit("stage", { stage: "objects", frameSeq: frame.seq });
    let t0 = Date.now();
    let objects: ObjectDetection[] = [];
    try { objects = await extractObjects(task, frame); } catch (e) { errors.push(String((e as Error).message)); }
    latencyMs.objects = Date.now() - t0;

    this.emit("stage", { stage: "actions", frameSeq: frame.seq });
    t0 = Date.now();
    let actions: ActionDetection[] = [];
    try { actions = await assignActions(task, frame, this.stream.before(frame, 2), objects); } catch (e) { errors.push(String((e as Error).message)); }
    latencyMs.actions = Date.now() - t0;

    this.emit("stage", { stage: "taskState", frameSeq: frame.seq });
    t0 = Date.now();
    let taskState: TaskState | null = null;
    const actionHistory = this.history.slice(-8).map((h) => ({ t: h.t, actions: h.actions }));
    try { taskState = await assignTaskState(task, frame, objects, actions, actionHistory); } catch (e) { errors.push(String((e as Error).message)); }
    latencyMs.taskState = Date.now() - t0;

    return { frameSeq: frame.seq, t: frame.t, objects, actions, taskState, latencyMs, errors };
  }
}
