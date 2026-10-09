/**
 * The three model roles of process 1. Each has its own prompt and output schema,
 * and each output is validated before it enters application state.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { ActionDetection, ObjectDetection, SensorSample, TaskDescription, TaskState, Vec3 } from "../../../shared/types.ts";
import { CAMERA } from "../../../shared/geometry.ts";
import { callModel } from "./provider.ts";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "systemx-frames-"));
function writeTemp(name: string, png: Buffer) {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, png);
  return p;
}
export function cleanupTemp() {
  fs.rmSync(TMP, { recursive: true, force: true });
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));

// ---------------------------------------------------------------- model_1 extract
const OBJECT_SCHEMA = (task: TaskDescription) => ({
  type: "object",
  properties: {
    objects: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string", enum: task.objects },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          box: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4, description: "[x1, y1, x2, y2] in pixels" },
        },
        required: ["label", "confidence", "box"],
      },
    },
  },
  required: ["objects"],
});

/** Look up the depth sample closest to a normalised pixel and return its world point. */
export function localize(sample: SensorSample, u: number, v: number): Vec3 | null {
  let best: { d: number; w: Vec3 } | null = null;
  for (const s of sample.depth) {
    const d = Math.hypot((s.u - u) * 16, (s.v - v) * 9);
    if (!best || d < best.d) best = { d, w: s.world };
  }
  return best && best.d < 1.2 ? best.w : null;
}

/** [model_1 extract]: object detection and localization on the current camera frame. */
export async function detectObjects(task: TaskDescription, sample: SensorSample, png: Buffer): Promise<ObjectDetection[]> {
  const img = writeTemp(`frame_${sample.t}.png`, png);
  const raw = await callModel<{ objects: { label: string; confidence: number; box: number[] }[] }>({
    role: "model_1",
    system:
      "You are an object detection and localization model running on an augmented-reality headset camera. " +
      "You report every instance of the known object classes visible in the image with a tight bounding box in pixel coordinates and a calibrated confidence. " +
      "Do not report objects that are not visible. Hands are not objects.",
    prompt:
      `Task the performer is doing: ${task.title}.\n` +
      `Known object classes: ${task.objects.join(", ")}.\n` +
      `The camera image is ${CAMERA.width}x${CAMERA.height} pixels. Return boxes as [x1, y1, x2, y2] in pixels.`,
    schema: OBJECT_SCHEMA(task),
    images: [img],
    imageDir: TMP,
  });
  fs.rmSync(img, { force: true });
  return (raw.objects ?? [])
    .filter((o) => task.objects.includes(o.label) && Array.isArray(o.box) && o.box.length === 4)
    .map((o) => {
      let [x1, y1, x2, y2] = o.box.map(Number);
      // accept normalised boxes too
      if (Math.max(x1, y1, x2, y2) <= 1.5) [x1, x2, y1, y2] = [x1 * CAMERA.width, x2 * CAMERA.width, y1 * CAMERA.height, y2 * CAMERA.height];
      const nx1 = clamp01(Math.min(x1, x2) / CAMERA.width);
      const ny1 = clamp01(Math.min(y1, y2) / CAMERA.height);
      const nx2 = clamp01(Math.max(x1, x2) / CAMERA.width);
      const ny2 = clamp01(Math.max(y1, y2) / CAMERA.height);
      const bbox: [number, number, number, number] = [nx1, ny1, Math.max(0.005, nx2 - nx1), Math.max(0.005, ny2 - ny1)];
      return {
        label: o.label,
        confidence: +clamp01(o.confidence).toFixed(3),
        bbox: bbox.map((x) => +x.toFixed(4)) as typeof bbox,
        position: localize(sample, nx1 + bbox[2] / 2, ny1 + bbox[3] / 2),
      };
    });
}

// ---------------------------------------------------------------- model_2 assign
const ACTION_SCHEMA = {
  type: "object",
  properties: {
    actions: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          action: { type: "string", description: "verb phrase, at most 6 words, e.g. 'pour water into dripper'" },
          confidence: { type: "number", minimum: 0, maximum: 1 },
        },
        required: ["action", "confidence"],
      },
    },
  },
  required: ["actions"],
};

/** [model_2 assign]: video-language action recognition over a short clip of frames. */
export async function recognizeActions(
  task: TaskDescription,
  clip: { sample: SensorSample; png: Buffer }[],
  objects: ObjectDetection[],
): Promise<ActionDetection[]> {
  const imgs = clip.map((c, i) => writeTemp(`clip_${clip[clip.length - 1].sample.t}_${i}.png`, c.png));
  const raw = await callModel<{ actions: ActionDetection[] }>({
    role: "model_2",
    system:
      "You are a video-language action recognition model for egocentric (first-person) video from an AR headset. " +
      "Given a short clip of consecutive frames, name the hand-object action the camera wearer is performing right now, as short verb phrases ranked by confidence. " +
      "If the wearer is idle or only looking around, say so (e.g. 'idle' or 'look around').",
    prompt:
      `Task context: ${task.title}. Steps:\n${task.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n` +
      `Clip: ${clip.length} frames, oldest first, spanning ${((clip[clip.length - 1].sample.t - clip[0].sample.t) / 1000).toFixed(1)} s.\n` +
      `Objects detected in the latest frame: ${objects.map((o) => `${o.label} (${o.confidence.toFixed(2)})`).join(", ") || "none"}.\n` +
      `Return up to 3 candidate actions.`,
    schema: ACTION_SCHEMA,
    images: imgs,
    imageDir: TMP,
  });
  imgs.forEach((p) => fs.rmSync(p, { force: true }));
  return (raw.actions ?? [])
    .filter((a) => typeof a.action === "string" && a.action.trim())
    .slice(0, 3)
    .map((a) => ({ action: a.action.trim().toLowerCase().split(/\s+/).slice(0, 6).join(" "), confidence: +clamp01(a.confidence).toFixed(3) }))
    .sort((a, b) => b.confidence - a.confidence);
}

// ---------------------------------------------------------------- model_3 assign
const STATE_SCHEMA = (task: TaskDescription) => ({
  type: "object",
  properties: {
    step: { type: "integer", minimum: -1, maximum: task.steps.length - 1, description: "0-based current step, -1 if not started" },
    stepConfidences: { type: "array", items: { type: "number" }, minItems: task.steps.length, maxItems: task.steps.length },
    errorDetected: { type: "boolean" },
    errorMessage: { type: "string", description: "empty if no error" },
    reasoning: { type: "string", description: "one or two sentences" },
  },
  required: ["step", "stepConfidences", "errorDetected", "errorMessage", "reasoning"],
});

export interface StepHistoryEntry {
  t: number;
  step: number;
  actions: string[];
  objects: string[];
}

/**
 * [model_3 assign]: HMM-like task-step prediction and error detection.
 * Its hidden state is the step belief; the history of previous cycles is its transition memory.
 */
export async function predictTaskState(
  task: TaskDescription,
  objects: ObjectDetection[],
  actions: ActionDetection[],
  history: StepHistoryEntry[],
  prior: TaskState | null,
): Promise<TaskState> {
  const raw = await callModel<{ step: number; stepConfidences: number[]; errorDetected: boolean; errorMessage: string; reasoning: string }>({
    role: "model_3",
    system:
      "You are an HMM-like task tracker for an AR task assistant. The hidden state is the task step the performer is on. " +
      "Steps normally advance in order; transitions are sticky (staying on the current step is most likely) and may only move forward by one step at a time unless the observations strongly indicate otherwise. " +
      "Update the belief over steps from the previous belief and the new observations (detected objects and recognised actions). " +
      "Also detect procedural errors: skipped steps, steps performed out of order, or a required object never used. Only flag an error when the evidence supports it.",
    prompt:
      `Task: ${task.title}\nSteps (0-based):\n${task.steps.map((s, i) => `${i}. ${s}`).join("\n")}\n\n` +
      `Previous belief: ${prior ? `step ${prior.step}, confidences [${prior.stepConfidences.map((c) => c.toFixed(2)).join(", ")}]` : "task not started"}\n` +
      `Recent history (oldest first):\n${history.map((h) => `t=${(h.t / 1000).toFixed(1)}s step=${h.step} actions=[${h.actions.join("; ")}] objects=[${h.objects.join(", ")}]`).join("\n") || "(none)"}\n\n` +
      `New observation:\n- actions: ${actions.map((a) => `${a.action} (${a.confidence.toFixed(2)})`).join("; ") || "none"}\n` +
      `- objects: ${objects.map((o) => `${o.label} (${o.confidence.toFixed(2)})`).join(", ") || "none"}\n\n` +
      `Return the updated step belief (one confidence per step), the most likely step, and any error.`,
    schema: STATE_SCHEMA(task),
  });
  const n = task.steps.length;
  let conf = Array.from({ length: n }, (_, i) => clamp01(Number(raw.stepConfidences?.[i] ?? 0)));
  const sum = conf.reduce((a, b) => a + b, 0);
  conf = sum > 0 ? conf.map((c) => +(c / sum).toFixed(3)) : conf.map(() => +(1 / n).toFixed(3));
  let step = Number.isInteger(raw.step) ? Math.max(-1, Math.min(n - 1, raw.step)) : conf.indexOf(Math.max(...conf));
  if (step < -1) step = -1;
  return {
    step,
    stepConfidences: conf,
    error: { detected: !!raw.errorDetected, message: raw.errorDetected ? (raw.errorMessage || "unspecified error").slice(0, 300) : null },
    reasoning: String(raw.reasoning ?? "").slice(0, 400),
  };
}
