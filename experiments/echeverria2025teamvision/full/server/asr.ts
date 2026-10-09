import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import type { SpeechSegment, Utterance } from './types.ts';

/**
 * model_1 [translate]: audio_streams_1* → transcripts_1*  (speech recognition)
 *
 * This is the single swap point for the speech-recognition model. The Claude CLI cannot take
 * audio, so providers are:
 *  - 'whisper': the openai-whisper CLI on PATH (`whisper`), run per microphone stream
 *  - 'sidecar': a reference transcript `<student>.ref.json` next to the WAV (written by the demo
 *    generator, i.e. the text that was synthesised). Used only when no ASR model is installed;
 *    the UI reports that this fallback is active.
 * Select with DEBRIEF_ASR=whisper|sidecar|auto (default auto: whisper if available).
 */
export type AsrProvider = 'whisper' | 'sidecar';

export function pickAsrProvider(): AsrProvider | null {
  const want = process.env.DEBRIEF_ASR ?? 'auto';
  if (want === 'whisper' || want === 'auto') {
    const ok = spawnSync('which', ['whisper']).status === 0;
    if (ok) return 'whisper';
    if (want === 'whisper') return null;
  }
  return 'sidecar';
}

export async function transcribe(
  stream: { student: string; path: string },
  speech: SpeechSegment[],
  provider: AsrProvider,
): Promise<Utterance[]> {
  const mine = speech.filter((s) => s.student === stream.student);
  let raw: Array<{ start: number; end: number; text: string }>;
  if (provider === 'whisper') {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asr-'));
    execFileSync('whisper', [stream.path, '--model', process.env.WHISPER_MODEL ?? 'base', '--language', 'en', '--output_format', 'json', '--output_dir', outDir], { stdio: 'ignore' });
    const file = path.join(outDir, path.basename(stream.path).replace(/\.[^.]+$/, '') + '.json');
    raw = (JSON.parse(fs.readFileSync(file, 'utf8')).segments ?? []).map((s: { start: number; end: number; text: string }) => ({
      start: s.start,
      end: s.end,
      text: s.text.trim(),
    }));
  } else {
    const ref = stream.path.replace(/\.wav$/i, '.ref.json');
    if (!fs.existsSync(ref)) throw new Error(`No ASR model installed and no reference transcript for ${stream.student}`);
    raw = JSON.parse(fs.readFileSync(ref, 'utf8'));
  }
  // Keep only recognised text that falls inside this student's detected speech (own-mic speech,
  // not cross-talk), so transcripts and speech_activity agree.
  const overlaps = (u: { start: number; end: number }) => mine.some((s) => s.start < u.end && s.end > u.start);
  return raw
    .filter((u) => u.text && overlaps(u))
    .map((u, i) => ({ id: `${stream.student}-${i}`, student: stream.student, start: u.start, end: u.end, text: u.text }));
}
