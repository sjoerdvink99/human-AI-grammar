// Process 1 (footage processing) and Process 2 (indexing). Triggered when a video is uploaded.
import { callModelJSON } from "./model.js";
import { embed } from "./embed.js";
import { upsert } from "./vectorIndex.js";
import { extractFrames, probe } from "./media.js";
import { FRAME_DIR, VIDEO_DIR, save, state } from "./store.js";
import type { Frame, Video } from "./types.js";
import path from "node:path";

function isStr(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

/** P1 tool_1 assign: r5 — numeric id for a new video. */
export function assignId(file: string, originalName: string): Video {
  const v: Video = {
    id: state.nextVideoId++, file, originalName, duration: 0, hasAudio: false,
    frames: [], title: "", summary: "", status: "uploaded",
  };
  return v;
}

/** P1 model_1 generate~: r2* → r3* (one call per video, captions for all its keyframes). */
export async function captionFrames(frames: Frame[]): Promise<string[]> {
  const list = frames.map((f, i) => `${i + 1}. ${path.join(FRAME_DIR, f.file)} (t=${f.time}s)`).join("\n");
  const prompt = `Read each of these ${frames.length} video keyframe images and write one factual caption per frame (one sentence: subjects, action, setting).
${list}
Reply with JSON only: {"captions": [string, ...]} with exactly ${frames.length} captions in the same order.`;
  const res = await callModelJSON(prompt, (v) => {
    const c = (v as { captions?: unknown }).captions;
    if (!Array.isArray(c) || c.length !== frames.length || !c.every(isStr)) throw new Error(`need ${frames.length} non-empty captions`);
    return c as string[];
  }, { readableDirs: [FRAME_DIR] });
  return res;
}

/** P1 model_2 generate~: r3* → r4 (title + summary). */
export async function summarizeVideo(video: Video): Promise<{ title: string; summary: string }> {
  const caps = video.frames.map((f) => `- t=${f.time}s: ${f.caption}`).join("\n");
  const prompt = `These are captions of keyframes from one video (duration ${video.duration.toFixed(1)}s, file "${video.originalName}"):
${caps}
Write a short title (max 8 words) and a summary (2-3 sentences) of what the video shows.
Reply with JSON only: {"title": string, "summary": string}`;
  return callModelJSON(prompt, (v) => {
    const o = v as { title?: unknown; summary?: unknown };
    if (!isStr(o.title) || !isStr(o.summary)) throw new Error("title and summary required");
    return { title: o.title.trim(), summary: o.summary.trim() };
  });
}

/** P1 tool_1 compose: r1..r5 → r6 gallery. */
export function composeGallery() {
  const ids = state.videos.map((v) => v.id);
  const rest = state.gallery.order.filter((id) => ids.includes(id));
  state.gallery.order = [...rest, ...ids.filter((id) => !rest.includes(id))];
}

/** Text that is embedded for a video (r4). */
export function descriptionText(v: Video) {
  return `${v.title}. ${v.summary}`;
}

/** Runs P1 then P2 for one uploaded video. */
export async function processVideo(video: Video) {
  const set = (status: Video["status"]) => { video.status = status; save(); };
  try {
    set("extracting");
    const info = await probe(path.join(VIDEO_DIR, video.file));
    video.duration = info.duration;
    video.hasAudio = info.hasAudio;
    video.frames = await extractFrames(video); // tool_1 extract
    set("captioning");
    const captions = await captionFrames(video.frames); // model_1 generate
    video.frames.forEach((f, i) => (f.caption = captions[i]));
    set("summarizing");
    Object.assign(video, await summarizeVideo(video)); // model_2 generate
    composeGallery(); // tool_1 compose (r5 assigned at upload)
    set("indexing");
    // Process 2: model_4 translate → r7, tool_2 compose → r8
    state.index = upsert(state.index, video.id, await embed(descriptionText(video)));
    set("ready");
  } catch (e) {
    video.error = e instanceof Error ? e.message : String(e);
    set("error");
  }
}
