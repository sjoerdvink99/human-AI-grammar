// Process 1: footage → frames → [model_1 generate]~ captions → [model_2 generate]~ narrations → ids → gallery.
// Process 2 is triggered at the end of each video's ingestion.
import { callModel } from "../model.ts";
import { CAPTION_PREAMBLE, NARRATION_PREAMBLE, composeCaptionPrompt, composeNarrationPrompt } from "../prompts.ts";
import { MEDIA_DIR, framePath, getVideo, updateVideo } from "../library.ts";
import { addToVectorStore } from "./vectorStore.ts";
import type { VisualNarration } from "../../shared/types.ts";

const CAPTION_BATCH = 6;

/** model_1 generate: captions for the sampled frames of one video. */
export async function captionFrames(videoId: number): Promise<void> {
  const v = getVideo(videoId);
  if (!v) throw new Error("unknown video");
  const frames = v.frames;
  for (let b = 0; b < frames.length; b += CAPTION_BATCH) {
    const batch = frames.slice(b, b + CAPTION_BATCH);
    const out = await callModel<{ captions: { index: number; caption: string }[] }>({
      role: "model_1",
      system: CAPTION_PREAMBLE,
      prompt: composeCaptionPrompt(batch.map((f) => ({ time: f.time, path: framePath(f.url) }))),
      schema: {
        type: "object",
        properties: {
          captions: {
            type: "array",
            items: {
              type: "object",
              properties: { index: { type: "integer" }, caption: { type: "string" } },
              required: ["index", "caption"],
            },
          },
        },
        required: ["captions"],
      },
      imagePaths: batch.map((f) => framePath(f.url)),
      imageDir: MEDIA_DIR,
    });
    for (const c of out.captions ?? []) {
      const f = batch[c.index];
      if (f && typeof c.caption === "string" && c.caption.trim()) f.caption = c.caption.trim();
    }
    updateVideo(videoId, { frames });
  }
  if (frames.some((f) => !f.caption)) throw new Error("model_1 did not caption every frame");
}

/** model_2 generate: one visual narration per video from its frame captions. */
export async function narrateVideo(videoId: number): Promise<VisualNarration> {
  const v = getVideo(videoId)!;
  const out = await callModel<VisualNarration>({
    role: "model_2",
    system: NARRATION_PREAMBLE,
    prompt: composeNarrationPrompt(v.filename, v.duration, v.frames.map((f) => ({ time: f.time, caption: f.caption ?? "" }))),
    schema: {
      type: "object",
      properties: { title: { type: "string" }, summary: { type: "string" } },
      required: ["title", "summary"],
    },
  });
  if (!out.title?.trim() || !out.summary?.trim()) throw new Error("empty narration");
  return { title: out.title.trim(), summary: out.summary.trim() };
}

const running = new Set<number>();

/** Runs process 1's model steps and then process 2 for one video. Re-entrant per video. */
export async function ingestVideo(videoId: number): Promise<void> {
  if (running.has(videoId)) return;
  running.add(videoId);
  try {
    updateVideo(videoId, { status: "captioning", error: undefined });
    await captionFrames(videoId);
    updateVideo(videoId, { status: "narrating" });
    const narration = await narrateVideo(videoId);
    updateVideo(videoId, { narration, status: "embedding" });
    await addToVectorStore(videoId, narration);
    updateVideo(videoId, { status: "ready" });
  } catch (e) {
    console.error(`[ingest ${videoId}]`, e);
    updateVideo(videoId, { status: "error", error: (e as Error).message });
  } finally {
    running.delete(videoId);
  }
}

// Serial queue so several uploads don't spawn many CLI processes at once.
let chain: Promise<void> = Promise.resolve();
export function enqueueIngest(videoId: number) {
  chain = chain.then(() => ingestVideo(videoId));
}
