import fs from "node:fs";
import path from "node:path";
import type { State, Timeline } from "./types.js";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
export const VIDEO_DIR = path.join(DATA_DIR, "videos");
export const FRAME_DIR = path.join(DATA_DIR, "frames");
export const EXPORT_DIR = path.join(DATA_DIR, "exports");
for (const d of [DATA_DIR, VIDEO_DIR, FRAME_DIR, EXPORT_DIR]) fs.mkdirSync(d, { recursive: true });

const STATE_FILE = path.join(DATA_DIR, "state.json");

function empty(): State {
  return {
    videos: [],
    gallery: { order: [], inTimeline: [] },
    index: [],
    chat: [],
    plan: [],
    timeline: { clips: [], version: 1 },
    timelineHistory: [],
    exports: [],
    nextVideoId: 1,
    nextClipId: 1,
  };
}

export const state: State = fs.existsSync(STATE_FILE)
  ? { ...empty(), ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) }
  : empty();

// Videos interrupted mid-processing by a restart are marked as errors so they can be retried.
for (const v of state.videos) if (v.status !== "ready" && v.status !== "error") v.status = "error";

export function save() {
  fs.writeFileSync(STATE_FILE + ".tmp", JSON.stringify(state, null, 1));
  fs.renameSync(STATE_FILE + ".tmp", STATE_FILE);
}

/** Every change to the timeline (r29_n → r29_n+1) goes through here so earlier versions are kept. */
export function updateTimeline(mutate: (t: Timeline) => Timeline) {
  const before = structuredClone(state.timeline);
  const next = mutate(structuredClone(state.timeline));
  state.timelineHistory.push(before);
  if (state.timelineHistory.length > 50) state.timelineHistory.shift();
  next.version = before.version + 1;
  state.timeline = next;
  state.gallery.inTimeline = [...new Set(next.clips.map((c) => c.videoId))];
  save();
  return before;
}
