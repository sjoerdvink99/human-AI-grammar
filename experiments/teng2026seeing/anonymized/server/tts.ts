// [model_4 translate]: r13 guidance (language) -> r14 speech (audio).
// Uses the macOS neural voices through `say`. Returns null when unavailable so
// the client can fall back to the browser's speechSynthesis.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export async function synthesizeSpeech(text: string): Promise<{ dataUrl: string; engine: string } | null> {
  if (process.platform !== 'darwin') return null;
  const dir = mkdtempSync(path.join(tmpdir(), 'systemx-tts-'));
  try {
    const input = path.join(dir, 'in.txt');
    const output = path.join(dir, 'out.wav');
    writeFileSync(input, text);
    const args = ['-f', input, '-o', output, '--file-format=WAVE', '--data-format=LEI16@22050'];
    if (process.env.TTS_VOICE) args.push('-v', process.env.TTS_VOICE);
    await new Promise<void>((resolve, reject) => {
      const child = spawn('say', args, { stdio: 'ignore' });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`say exited ${code}`))));
    });
    const b64 = readFileSync(output).toString('base64');
    return { dataUrl: `data:audio/wav;base64,${b64}`, engine: 'macOS say' };
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
