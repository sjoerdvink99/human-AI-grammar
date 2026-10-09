// Process 1: (r1) → tool_1 extract → tool_2 extract → model_1 extract~ → model_2 extract~ → tool_1 compose → (r1 + r7)
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { transcribeSpeech } from "./asr.ts";
import { callModel } from "./model.ts";
import { readJson, videoDir, videoUrl, writeJson } from "./store.ts";
import { composeIndex, extractTracks, readText } from "./tools/tool1.ts";
import { extractKeyframes } from "./tools/tool2.ts";
import type { FrameCaption, Keyframe, PipelineStatus, SpeechSegment, VideoAsset, VideoIndex } from "./types.ts";

const BATCH = 6;

async function setStatus(videoId: string, step: PipelineStatus["step"], message: string) {
  const s: PipelineStatus = { videoId, step, message, updatedAt: new Date().toISOString() };
  await writeJson(path.join(videoDir(videoId), "status.json"), s);
  console.log(`[process 1] ${videoId}: ${step} — ${message}`);
}

/** [model_1 extract]~ : r4* keyframes → r5* captions (one per keyframe, validated). */
export async function captionKeyframes(r4: Keyframe[], title: string): Promise<FrameCaption[]> {
  const batches: Keyframe[][] = [];
  for (let i = 0; i < r4.length; i += BATCH) batches.push(r4.slice(i, i + BATCH));
  const Out = z.object({ captions: z.array(z.object({ image: z.number().int(), caption: z.string().min(1) })) });
  const results = await mapLimit(batches, 3, async (batch) => {
    const out = await callModel({
      role: "model_1",
      op: "model_1 extract",
      images: batch.map((f) => f.path),
      schema: Out,
      prompt:
        `These are ${batch.length} keyframes, in order, from an instructional video titled "${title}". ` +
        `Timestamps: ${batch.map((f, i) => `image ${i + 1} at ${f.t.toFixed(1)}s`).join(", ")}.\n` +
        `For each image give one caption of 1–2 sentences describing the visible action, objects, quantities and any on-screen text. ` +
        `Return exactly ${batch.length} captions, with "image" set to the image number (1-based).`,
    });
    // validation: exactly one caption per keyframe; missing ones are marked rather than invented
    return batch.map((f, i) => ({ t: f.t, caption: out.captions.find((c) => c.image === i + 1)?.caption ?? "(no caption)" }));
  });
  return results.flat();
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

export async function runProcess1(r1: VideoAsset): Promise<VideoIndex> {
  const dir = videoDir(r1.id);
  try {
    await setStatus(r1.id, "tool_1 extract", "Extracting the soundtrack and any embedded text");
    const sidecar = await readText(path.join(dir, "subtitles.txt"));
    const { r2, r3, duration, title } = await extractTracks(r1, dir, sidecar);
    r1.duration = duration;
    r1.title = title;
    await writeJson(path.join(dir, "video.json"), r1);

    await setStatus(r1.id, "tool_2 extract", "Sampling keyframes");
    const r4 = await extractKeyframes(r1, duration, dir, videoUrl(r1.id));

    await setStatus(r1.id, "model_1 extract", `Describing ${r4.length} keyframes`);
    const r5 = await captionKeyframes(r4, title);

    await setStatus(r1.id, "model_2 extract", r3.hasAudio ? "Transcribing narration" : "No audio track");
    const r6: SpeechSegment[] = r3.hasAudio ? await transcribeSpeech(r3.path, duration) : [];

    await writeJson(path.join(dir, "artifacts.json"), { r2, r3, r4, r5, r6 });

    await setStatus(r1.id, "tool_1 compose", "Building the video index");
    const r7 = composeIndex({ videoId: r1.id, title, duration, r2, r5, r6 });
    await writeJson(path.join(dir, "index.json"), r7);
    await setStatus(r1.id, "done", `${r7.segments.length} segments indexed`);
    return r7;
  } catch (e) {
    await setStatus(r1.id, "error", (e as Error).message);
    throw e;
  }
}

export async function loadVideo(id: string) {
  const dir = videoDir(id);
  const [asset, index, status, artifacts] = await Promise.all([
    readJson<VideoAsset>(path.join(dir, "video.json")),
    readJson<VideoIndex>(path.join(dir, "index.json")),
    readJson<PipelineStatus>(path.join(dir, "status.json")),
    readJson<unknown>(path.join(dir, "artifacts.json")),
  ]);
  return { asset, index, status, artifacts };
}

export async function listVideos() {
  const root = path.dirname(videoDir("x"));
  const ids = await fs.readdir(root).catch(() => [] as string[]);
  const vids = await Promise.all(ids.map((id) => loadVideo(id)));
  return vids.filter((v) => v.asset).map((v) => ({ asset: v.asset!, status: v.status }));
}
