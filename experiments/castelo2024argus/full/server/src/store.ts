/** sessions_1: stored recorded sessions on disk, and the [tool select] that filters them (process 3). */
import fs from "node:fs";
import path from "node:path";
import { NUMERIC_META_FIELDS, type InferenceResult, type SensorSample, type Session, type SessionFilters, type SessionMeta, type TaskDescription } from "../../shared/types.ts";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(process.cwd(), "data", "sessions"));
fs.mkdirSync(DATA_DIR, { recursive: true });

export function computeMeta(
  id: string,
  name: string,
  task: TaskDescription,
  samples: SensorSample[],
  inferences: InferenceResult[],
  createdAt = new Date().toISOString(),
): SessionMeta {
  const objs = inferences.flatMap((i) => i.objects.map((o) => o.confidence));
  const acts = inferences.flatMap((i) => i.actions.map((a) => a.confidence));
  const mean = (xs: number[]) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(3) : 0);
  let errors = 0;
  let prevErr = false;
  for (const i of inferences) {
    if (i.taskState.error.detected && !prevErr) errors++;
    prevErr = i.taskState.error.detected;
  }
  const t0 = samples[0]?.t ?? 0;
  const t1 = samples[samples.length - 1]?.t ?? 0;
  return {
    id,
    name,
    task: task.title,
    createdAt,
    durationSec: +((t1 - t0) / 1000).toFixed(1),
    frameCount: samples.length,
    inferenceCount: inferences.length,
    meanObjectConfidence: mean(objs),
    meanActionConfidence: mean(acts),
    errorCount: errors,
    stepsReached: inferences.length ? Math.max(...inferences.map((i) => i.taskState.step)) + 1 : 0,
    provider: inferences[0]?.provider ?? "none",
  };
}

/** [tool execute] (stop): persist a recording as a session. Frames go to frames/<t>.png. */
export function saveSession(task: TaskDescription, samples: { sample: SensorSample; png: Buffer }[], inferences: InferenceResult[], name?: string): SessionMeta {
  const id = new Date().toISOString().replace(/[:.]/g, "-") + "-" + Math.random().toString(36).slice(2, 6);
  const dir = path.join(DATA_DIR, id);
  fs.mkdirSync(path.join(dir, "frames"), { recursive: true });
  const t0 = samples[0]?.sample.t ?? 0;
  // timestamps in a session are relative to the start of the recording
  const outSamples: SensorSample[] = samples.map(({ sample, png }) => {
    const t = sample.t - t0;
    fs.writeFileSync(path.join(dir, "frames", `${t}.png`), png);
    return { ...sample, t, frameId: `${t}` };
  });
  const outInf = inferences
    .filter((i) => i.t >= t0)
    .map((i) => ({ ...i, t: i.t - t0, frameId: `${i.t - t0}` }));
  const meta = computeMeta(id, name ?? `Session ${new Date().toLocaleString()}`, task, outSamples, outInf);
  const session: Session = { meta, task, samples: outSamples, inferences: outInf };
  fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify(session));
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));
  return meta;
}

export function listSessions(): SessionMeta[] {
  if (!fs.existsSync(DATA_DIR)) return [];
  return fs
    .readdirSync(DATA_DIR)
    .filter((d) => fs.existsSync(path.join(DATA_DIR, d, "meta.json")))
    .map((d) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, d, "meta.json"), "utf8")) as SessionMeta)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** [tool select] (process 3): sessions whose metadata fall inside every brushed range. */
export function filterSessions(sessions: SessionMeta[], filters: SessionFilters): SessionMeta[] {
  return sessions.filter((s) =>
    NUMERIC_META_FIELDS.every((f) => {
      const r = filters[f];
      return !r || (s[f] >= r[0] && s[f] <= r[1]);
    }),
  );
}

export function loadSession(id: string): Session | null {
  if (!/^[\w-]+$/.test(id)) return null;
  const p = path.join(DATA_DIR, id, "session.json");
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as Session) : null;
}

export function framePath(id: string, frame: string): string | null {
  if (!/^[\w-]+$/.test(id) || !/^\d+$/.test(frame)) return null;
  const p = path.join(DATA_DIR, id, "frames", `${frame}.png`);
  return fs.existsSync(p) ? p : null;
}
