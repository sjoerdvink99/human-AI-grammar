// tool_3 translate: (r5 clips)* -> (r8 transcripts)*  (speech-to-text)
// Provider order: WHISPER_CMD (any CLI that prints a transcript for an audio file path) ->
// transcript captured by the browser's speech recognizer while recording -> empty.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Clip, Transcript, Zone } from '../shared/types';

const run = promisify(execFile);

async function whisper(path: string): Promise<string | undefined> {
  const cmd = process.env.WHISPER_CMD;
  if (!cmd) return undefined;
  const [bin, ...args] = cmd.split(' ').filter(Boolean);
  const { stdout } = await run(bin, [...args, path], { timeout: 300_000, maxBuffer: 10 * 1024 * 1024 });
  return stdout.trim();
}

export async function transcribe(clips: Clip[], zones: Zone[], audioPath: (file: string) => string): Promise<Transcript[]> {
  const out: Transcript[] = [];
  for (const z of zones) {
    const clip = clips.find((c) => c.anchorId === z.anchorId);
    if (!clip) {
      out.push({ clipId: '', zoneId: z.id, text: '', source: 'none' });
      continue;
    }
    let text: string | undefined;
    let source: Transcript['source'] = 'none';
    try {
      text = await whisper(audioPath(clip.file));
      if (text !== undefined) source = 'whisper';
    } catch (e) {
      console.warn('WHISPER_CMD failed, falling back:', (e as Error).message);
    }
    if (text === undefined && clip.liveTranscript?.trim()) {
      text = clip.liveTranscript.trim();
      source = clip.liveSource === 'tts-script' ? 'tts-script' : 'browser';
    }
    out.push({ clipId: clip.id, zoneId: z.id, text: text ?? '', source });
  }
  return out;
}
