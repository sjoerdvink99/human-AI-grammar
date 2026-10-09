// tool_4: speech synthesis and word timing. Uses macOS `say` to produce WAV; word timings are
// estimated proportionally to word length over the measured audio duration. Swap point: synthesize().
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { ASSET_DIR } from './imageGen.ts';
import type { WordTiming } from '../shared/types.ts';

const RATE = 22050;

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((res, rej) => {
    const c = spawn(cmd, args);
    c.on('error', rej);
    c.on('close', (code) => (code === 0 ? res() : rej(new Error(`${cmd} exited ${code}`))));
  });
}

export function estimateWordTimings(text: string, duration: number, lead = 0.05): WordTiming[] {
  const words = text.split(/\s+/).filter(Boolean);
  const weights = words.map((w) => w.replace(/[^\w$%.]/g, '').length + 2 + (/[.,;:!?]$/.test(w) ? 3 : 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const span = Math.max(0.1, duration - lead * 2);
  let t = lead;
  return words.map((word, i) => {
    const d = (weights[i] / total) * span;
    const wt = { word, start: +t.toFixed(3), end: +(t + d).toFixed(3) };
    t += d;
    return wt;
  });
}

export async function synthesize(text: string): Promise<{ url: string | null; duration: number; words: WordTiming[] }> {
  const name = `tts-${crypto.randomBytes(6).toString('hex')}.wav`;
  const file = path.join(ASSET_DIR, name);
  try {
    await fs.mkdir(ASSET_DIR, { recursive: true });
    const args = ['-o', file, `--data-format=LEI16@${RATE}`];
    if (process.env.TTS_VOICE) args.push('-v', process.env.TTS_VOICE);
    await run('say', [...args, text]);
    const buf = await fs.readFile(file);
    // locate the "data" chunk to compute duration
    let off = 12;
    let dataBytes = buf.length - 44;
    while (off < buf.length - 8) {
      const id = buf.toString('ascii', off, off + 4);
      const size = buf.readUInt32LE(off + 4);
      if (id === 'data') {
        dataBytes = size;
        break;
      }
      off += 8 + size;
    }
    const duration = dataBytes / (RATE * 2);
    return { url: `/assets-gen/${name}`, duration, words: estimateWordTimings(text, duration) };
  } catch {
    // no speech engine available: silent narration with estimated reading time
    const duration = Math.max(1.5, text.split(/\s+/).length * 0.4);
    return { url: null, duration, words: estimateWordTimings(text, duration) };
  }
}
