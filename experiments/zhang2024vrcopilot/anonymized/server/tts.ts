// model_4 translate: language -> audio. Uses the macOS speech synthesizer; swap here for another TTS.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function synthesize(text: string): Promise<Buffer> {
  if (process.platform !== 'darwin') throw new Error('server TTS requires macOS `say`');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tts-'));
  const file = path.join(dir, 'out.wav');
  try {
    await new Promise<void>((resolve, reject) =>
      execFile('say', ['-o', file, '--data-format=LEI16@22050', '--', text.slice(0, 1000)], (err) => (err ? reject(err) : resolve())),
    );
    return await readFile(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
