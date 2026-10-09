// tool_2: keyframe extraction (deterministic).
import fs from "node:fs/promises";
import path from "node:path";
import { ffmpeg } from "../ffmpeg.ts";
import type { Keyframe, VideoAsset } from "../types.ts";

const MAX_FRAMES = Number(process.env.MAX_KEYFRAMES ?? 24);
const MIN_INTERVAL = Number(process.env.MIN_KEYFRAME_INTERVAL ?? 4);

/** [tool_2 extract]: r1 → r4* keyframes sampled at an even interval. */
export async function extractKeyframes(r1: VideoAsset, duration: number, workDir: string, urlBase: string): Promise<Keyframe[]> {
  const dir = path.join(workDir, "frames");
  await fs.mkdir(dir, { recursive: true });
  const interval = Math.max(MIN_INTERVAL, duration / MAX_FRAMES);
  const times: number[] = [];
  for (let t = 0; t < Math.max(duration, 0.1); t += interval) times.push(Number(t.toFixed(2)));
  const frames: Keyframe[] = [];
  for (const [i, t] of times.entries()) {
    const name = `frame_${String(i).padStart(3, "0")}.jpg`;
    const out = path.join(dir, name);
    // seek slightly into the interval so the first frame isn't a black fade-in
    const at = Math.min(t + Math.min(0.5, interval / 4), Math.max(0, duration - 0.05));
    const { code } = await ffmpeg(["-y", "-hide_banner", "-loglevel", "error", "-ss", String(at), "-i", r1.path, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", out]);
    if (code === 0) frames.push({ t, path: out, url: `${urlBase}/frames/${name}` });
  }
  return frames;
}
