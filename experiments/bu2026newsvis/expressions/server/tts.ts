import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NarrationSegment, WordTimings } from '../shared/types.ts';

export const AUDIO_DIR = join(import.meta.dirname, 'audio');
mkdirSync(AUDIO_DIR, { recursive: true });

function run(cmd: string, args: string[]) {
  return new Promise<void>((res, rej) => execFile(cmd, args, (e) => (e ? rej(e) : res())));
}

/** Duration of a PCM WAV file from its header. */
function wavDuration(path: string): number {
  const b = readFileSync(path);
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') byteRate = b.readUInt32LE(off + 16);
    if (id === 'data') return byteRate ? size / byteRate : 0;
    off += 8 + size + (size % 2);
  }
  return 0;
}

/** Word timings estimated by distributing duration over words by character length. */
export function estimateWordTimings(text: string, duration: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const weights = words.map((w) => w.length + 2 + (/[.,;:!?]$/.test(w) ? 3 : 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let t = 0;
  return words.map((word, i) => {
    const d = (weights[i] / total) * duration;
    const out = { word, start: Math.round(t * 1000) / 1000, end: Math.round((t + d) * 1000) / 1000 };
    t += d;
    return out;
  });
}

/** tool_4 translate: narration text -> narration segment (audio) + word timings. */
export async function synthesize(planId: string, text: string, voice?: string): Promise<{ segment: NarrationSegment; timings: WordTimings }> {
  const clean = text.replace(/\s+/g, ' ').trim();
  const hash = createHash('sha1').update(`${voice ?? ''}|${clean}`).digest('hex').slice(0, 16);
  const file = join(AUDIO_DIR, `${hash}.wav`);
  let url: string | null = `/audio/${hash}.wav`;
  let duration: number;
  try {
    if (!existsSync(file)) {
      const args = ['-o', file, '--data-format=LEI16@22050'];
      if (voice) args.push('-v', voice);
      args.push(clean || '.');
      await run('say', args);
    }
    duration = wavDuration(file);
  } catch {
    // No TTS available: silent segment with an estimated speaking duration (~2.6 words/s).
    url = null;
    duration = Math.max(1.5, clean.split(/\s+/).length / 2.6);
  }
  return { segment: { planId, url, duration }, timings: { planId, words: estimateWordTimings(clean, duration) } };
}
