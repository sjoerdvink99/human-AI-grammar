/**
 * Process 1 (Generate Visual Narrations) and process 2 (Construct Semantic Video Index).
 */
import fs from 'node:fs';
import path from 'node:path';
import { callModel, embed } from './llm.js';
import { FFMPEG, probe, run } from './ffmpeg.js';
import { CAPTION_SYSTEM, NARRATION_SYSTEM } from './prompts.js';
import { FOOTAGE_DIR, FRAMES_DIR, getVideo, updateVideo, Video, videos } from './store.js';
import { vectorStore } from './state.js';

const CAPTION_BATCH = Number(process.env.CAPTION_BATCH ?? 12);
const CAPTION_CONCURRENCY = Number(process.env.CAPTION_CONCURRENCY ?? 3);

export const frameDir = (id: number) => path.join(FRAMES_DIR, String(id));
/** Frame i (0-based) shows second i of the video. */
export const frameFile = (id: number, i: number) => path.join(frameDir(id), `${String(i + 1).padStart(5, '0')}.jpg`);

/** tool_1 extract: sample one frame per second. */
export async function sampleFrames(v: Video): Promise<number> {
  const dir = frameDir(v.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  await run(FFMPEG, [
    '-v', 'error', '-i', path.join(FOOTAGE_DIR, v.file),
    '-vf', 'fps=1,scale=384:-2', '-q:v', '4', path.join(dir, '%05d.jpg'),
  ]);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).length;
}

const captionSchema = {
  type: 'object',
  properties: {
    captions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { frame: { type: 'integer' }, caption: { type: 'string' } },
        required: ['frame', 'caption'],
      },
    },
  },
  required: ['captions'],
};

/** model_1 generate~: caption every sampled frame (in batches). */
export async function captionFrames(v: Video, onProgress: (done: number) => void): Promise<string[]> {
  const captions: string[] = new Array(v.frameCount).fill('');
  const batches: number[][] = [];
  for (let i = 0; i < v.frameCount; i += CAPTION_BATCH)
    batches.push(Array.from({ length: Math.min(CAPTION_BATCH, v.frameCount - i) }, (_, k) => i + k));
  let done = 0;
  const work = async (batch: number[]) => {
    const list = batch.map((i) => `frame ${i}: ${frameFile(v.id, i)}`).join('\n');
    const res = await withRetry(() =>
      callModel<{ captions: { frame: number; caption: string }[] }>({
        role: 'vision',
        system: CAPTION_SYSTEM,
        imageDir: frameDir(v.id),
        schema: captionSchema,
        prompt: `Caption these ${batch.length} frames (read each image file):\n${list}`,
      }),
    );
    for (const c of res.captions) if (batch.includes(c.frame)) captions[c.frame] = c.caption.trim();
    // Validation: every frame must end up with a caption.
    for (const i of batch) if (!captions[i]) captions[i] = i > 0 && captions[i - 1] ? captions[i - 1] : '(no caption)';
    done += batch.length;
    onProgress(done);
  };
  await pool(batches, CAPTION_CONCURRENCY, work);
  return captions;
}

const narrationSchema = {
  type: 'object',
  properties: { title: { type: 'string' }, summary: { type: 'string' } },
  required: ['title', 'summary'],
};

/** model_2 generate~: semantic title and summary from the frame captions. */
export async function narrate(captions: string[]): Promise<{ title: string; summary: string }> {
  const res = await withRetry(() =>
    callModel<{ title: string; summary: string }>({
      role: 'llm',
      system: NARRATION_SYSTEM,
      schema: narrationSchema,
      prompt: captions.map((c, i) => `[${fmt(i)}] ${c}`).join('\n'),
    }),
  );
  if (!res.title?.trim() || !res.summary?.trim()) throw new Error('Narration is missing a title or summary');
  return { title: res.title.trim(), summary: res.summary.trim() };
}

/** Process 2: model_4 translate + tool_2 compose. */
export async function indexVideo(v: Video) {
  const vec = await embed(`${v.title}. ${v.summary}`);
  vectorStore.upsert(v.id, vec);
}

/** Process 1 then process 2 for one video. */
export async function preprocess(id: number) {
  const v = getVideo(id);
  if (!v) return;
  try {
    updateVideo(id, { status: 'sampling', progress: 'Sampling frames', error: undefined });
    const { duration } = await probe(path.join(FOOTAGE_DIR, v.file));
    const frameCount = await sampleFrames(v);
    if (!frameCount) throw new Error('No frames could be sampled');
    updateVideo(id, { duration, frameCount, status: 'captioning', progress: `Captioning 0/${frameCount}` });
    const frameCaptions = await captionFrames(getVideo(id)!, (n) =>
      updateVideo(id, { progress: `Captioning ${n}/${frameCount}` }),
    );
    updateVideo(id, { frameCaptions, status: 'narrating', progress: 'Writing title and summary' });
    const { title, summary } = await narrate(frameCaptions);
    updateVideo(id, { title, summary, status: 'indexing', progress: 'Indexing' });
    await indexVideo(getVideo(id)!);
    updateVideo(id, { status: 'ready', progress: undefined });
  } catch (e: any) {
    console.error(`preprocess ${id} failed`, e);
    updateVideo(id, { status: 'error', error: String(e?.message ?? e).slice(0, 500), progress: undefined });
  }
}

/* A simple serial queue so several uploads do not start dozens of CLI processes at once. */
let running = false;
const queue: number[] = [];
export function enqueue(id: number) {
  if (!queue.includes(id)) queue.push(id);
  void drain();
}
async function drain() {
  if (running) return;
  running = true;
  while (queue.length) await preprocess(queue.shift()!);
  running = false;
}
export function resumePending() {
  for (const v of videos()) if (v.status === 'queued') enqueue(v.id);
  // Re-index ready videos that are missing from the vector store.
  for (const v of videos()) if (v.status === 'ready' && !vectorStore.has(v.id)) void indexVideo(v);
}

export function fmt(sec: number) {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (idx < items.length) await fn(items[idx++]);
    }),
  );
}
