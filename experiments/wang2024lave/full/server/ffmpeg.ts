/** Wrappers around the bundled ffmpeg binary (tool_1 frame sampling, tool_3 synthesis). */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const FFMPEG: string = process.env.FFMPEG_PATH ?? require('ffmpeg-static');

export function run(bin: string, args: string[], allowFail = false): Promise<{ out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args);
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) =>
      code === 0 || allowFail ? resolve({ out, err }) : reject(new Error(`${bin} exited ${code}: ${err.slice(-1500)}`)),
    );
  });
}

/** Duration and audio presence, parsed from `ffmpeg -i` (ffprobe-static ships no arm64 binary). */
export async function probe(file: string): Promise<{ duration: number; hasAudio: boolean }> {
  const { err } = await run(FFMPEG, ['-hide_banner', '-i', file], true);
  const m = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) throw new Error(`Could not read video duration: ${err.slice(-500)}`);
  return {
    duration: Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]),
    hasAudio: /Stream #.*Audio:/.test(err),
  };
}
