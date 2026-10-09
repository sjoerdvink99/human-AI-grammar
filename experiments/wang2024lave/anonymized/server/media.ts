// tool_1 extract (keyframes) and tool_3 execute (render) — deterministic ffmpeg code.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { createRequire } from "node:module";
import type { Clip, Frame, Resolution, Video } from "./types.js";
import { EXPORT_DIR, FRAME_DIR, VIDEO_DIR } from "./store.js";

const require = createRequire(import.meta.url);
const FFMPEG: string = process.env.FFMPEG ?? require("ffmpeg-static");
const run = promisify(execFile);

/** Reads duration and audio presence from `ffmpeg -i` (which exits non-zero without an output). */
export async function probe(file: string): Promise<{ duration: number; hasAudio: boolean }> {
  const stderr = await new Promise<string>((resolve) =>
    execFile(FFMPEG, ["-hide_banner", "-i", file], (_err, _out, err) => resolve(String(err))),
  );
  const m = stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!m) throw new Error("could not read video duration (is this a video file?)");
  return {
    duration: Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]),
    hasAudio: /Stream #.*Audio:/.test(stderr),
  };
}

export const FRAMES_PER_VIDEO = 8;

/** P1 tool_1 extract: r1 → r2, evenly spaced keyframes. */
export async function extractFrames(video: Video): Promise<Frame[]> {
  const n = Math.max(1, Math.min(FRAMES_PER_VIDEO, Math.ceil(video.duration / 1.5)));
  const frames: Frame[] = [];
  for (let i = 0; i < n; i++) {
    const time = Math.min(video.duration - 0.05, ((i + 0.5) * video.duration) / n);
    const file = `v${video.id}_${i}.jpg`;
    await run(FFMPEG, [
      "-loglevel", "error", "-y", "-ss", time.toFixed(2), "-i", path.join(VIDEO_DIR, video.file),
      "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", path.join(FRAME_DIR, file),
    ]);
    frames.push({ file, time: Math.round(time * 100) / 100, caption: "" });
  }
  return frames;
}

const HEIGHT: Record<Resolution, number> = { "480p": 480, "720p": 720, "1080p": 1080 };

/** P15 tool_3 execute: r29 + r1* + r49 → r50 (mp4). */
export async function render(clips: Clip[], videos: Video[], resolution: Resolution): Promise<string> {
  if (!clips.length) throw new Error("timeline is empty");
  const h = HEIGHT[resolution];
  const w = Math.round((h * 16) / 9 / 2) * 2;
  const byId = new Map(videos.map((v) => [v.id, v]));
  const used = clips.map((c) => {
    const v = byId.get(c.videoId);
    if (!v) throw new Error(`video ${c.videoId} missing`);
    return { c, v };
  });
  const withAudio = used.every((u) => u.v.hasAudio);
  const args = ["-loglevel", "error", "-y"];
  for (const { v } of used) args.push("-i", path.join(VIDEO_DIR, v.file));
  const filters: string[] = [];
  let concatIn = "";
  used.forEach(({ c }, i) => {
    filters.push(
      `[${i}:v]trim=start=${c.start}:end=${c.end},setpts=PTS-STARTPTS,` +
        `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`,
    );
    if (withAudio) {
      filters.push(`[${i}:a]atrim=start=${c.start}:end=${c.end},asetpts=PTS-STARTPTS,aresample=48000[a${i}]`);
      concatIn += `[v${i}][a${i}]`;
    } else concatIn += `[v${i}]`;
  });
  filters.push(`${concatIn}concat=n=${used.length}:v=1:a=${withAudio ? 1 : 0}[outv]${withAudio ? "[outa]" : ""}`);
  const out = `export_${Date.now()}_${resolution}.mp4`;
  args.push("-filter_complex", filters.join(";"), "-map", "[outv]");
  if (withAudio) args.push("-map", "[outa]", "-c:a", "aac");
  args.push("-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path.join(EXPORT_DIR, out));
  await run(FFMPEG, args, { maxBuffer: 1 << 24 });
  return out;
}
