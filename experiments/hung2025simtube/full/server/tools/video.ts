// tool_1: video preprocessing and frame-audio alignment (deterministic, ffmpeg).
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import type { Frame, PanelDialogue, TranscriptSegment } from '../../shared/types.ts';

const FFMPEG = (ffmpegPath as unknown as string) || 'ffmpeg';
export const MAX_FRAMES = Number(process.env.MAX_FRAMES || 24);
export const FRAMES_PER_PANEL = 4;

function ffmpeg(args: string[], binaryOut = false): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', ...args]);
    const out: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (d) => binaryOut && out.push(d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out), stderr: err }));
  });
}

export async function probeDuration(videoPath: string): Promise<number> {
  const { stderr } = await ffmpeg(['-i', videoPath]);
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) throw new Error('Could not read video duration — is this a valid video file?');
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export async function extractFirstFrame(videoPath: string, outPath: string) {
  const r = await ffmpeg(['-y', '-ss', '0.5', '-i', videoPath, '-frames:v', '1', '-vf', 'scale=640:-2', outPath]);
  if (r.code !== 0) await ffmpeg(['-y', '-i', videoPath, '-frames:v', '1', '-vf', 'scale=640:-2', outPath]);
}

/** tool_1 decompose: video -> frames* + audio */
export async function decomposeVideo(videoPath: string, dir: string, durationSec: number): Promise<{ frames: Frame[]; audio: Float32Array }> {
  const framesDir = path.join(dir, 'frames');
  await fs.mkdir(framesDir, { recursive: true });
  const interval = Math.max(2, durationSec / MAX_FRAMES);
  const r = await ffmpeg(['-y', '-i', videoPath, '-vf', `fps=1/${interval.toFixed(3)},scale=480:-2`, '-q:v', '4', '-frames:v', String(MAX_FRAMES), path.join(framesDir, 'frame_%04d.jpg')]);
  if (r.code !== 0) throw new Error('Frame extraction failed: ' + r.stderr.slice(-300));
  const files = (await fs.readdir(framesDir)).filter((f) => f.endsWith('.jpg')).sort();
  const frames: Frame[] = files.map((f, i) => ({ index: i, timeSec: Math.min(durationSec, i * interval), file: `frames/${f}` }));

  const a = await ffmpeg(['-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'], true);
  const buf = a.code === 0 ? a.stdout : Buffer.alloc(0);
  const audio = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4)).slice();
  return { frames, audio };
}

/** tool_1 compose: frames* + transcript -> panel_dialogues* (2x2 tiled frames + speech in that window) */
export async function composePanels(dir: string, frames: Frame[], transcript: TranscriptSegment[], durationSec: number): Promise<PanelDialogue[]> {
  const panelsDir = path.join(dir, 'panels');
  await fs.mkdir(panelsDir, { recursive: true });
  const panels: PanelDialogue[] = [];
  for (let p = 0; p * FRAMES_PER_PANEL < frames.length; p++) {
    const group = frames.slice(p * FRAMES_PER_PANEL, (p + 1) * FRAMES_PER_PANEL);
    const start = group[0].timeSec;
    const next = frames[(p + 1) * FRAMES_PER_PANEL];
    const end = next ? next.timeSec : durationSec;
    const imageFile = `panels/panel_${String(p + 1).padStart(2, '0')}.jpg`;
    const inputs = group.flatMap((f) => ['-i', path.join(dir, f.file)]);
    const n = group.length;
    const filter = `${group.map((_, i) => `[${i}:v]scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2[f${i}]`).join(';')};` +
      (n === 1 ? `[f0]copy[out]` : `${group.map((_, i) => `[f${i}]`).join('')}xstack=inputs=${n}:layout=${['0_0', 'w0_0', '0_h0', 'w0_h0'].slice(0, n).join('|')}:fill=black[out]`);
    const r = await ffmpeg(['-y', ...inputs, '-filter_complex', filter, '-map', '[out]', '-frames:v', '1', '-q:v', '4', path.join(dir, imageFile)]);
    if (r.code !== 0) throw new Error('Panel composition failed: ' + r.stderr.slice(-300));
    const dialogue = transcript
      .filter((s) => s.end > start && s.start < end)
      .map((s) => s.text)
      .join(' ')
      .trim();
    panels.push({ index: p, start, end, imageFile, frameIndices: group.map((f) => f.index), dialogue });
  }
  return panels;
}
