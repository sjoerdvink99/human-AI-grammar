// P7 [tool_2 translate]: r16 + r17 → r18 (speech audio). Deterministic TTS via macOS `say`.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Tone } from '../src/types.js';

const CACHE = join(process.cwd(), '.tts-cache');

/** Tone → speaking rate (words per minute) and voice. */
const TONE_VOICE: Record<Tone, { rate: number; voice: string }> = {
  cheerful: { rate: 185, voice: 'Samantha' },
  curious: { rate: 165, voice: 'Samantha' },
  gentle: { rate: 145, voice: 'Samantha' },
  excited: { rate: 205, voice: 'Samantha' },
  calm: { rate: 135, voice: 'Samantha' },
};

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((res, rej) => execFile(cmd, args, (e) => (e ? rej(e) : res())));
}

export async function synthesize(text: string, tone: Tone): Promise<Buffer> {
  mkdirSync(CACHE, { recursive: true });
  const { rate, voice } = TONE_VOICE[tone];
  const key = createHash('sha1').update(`${tone}|${text}`).digest('hex');
  const file = join(CACHE, `${key}.wav`);
  if (!existsSync(file)) {
    const base = ['-r', String(rate), '-o', file, '--data-format=LEI16@22050', text];
    try {
      await run('say', ['-v', voice, ...base]);
    } catch {
      await run('say', base); // voice not installed → system default voice
    }
  }
  return readFileSync(file);
}
