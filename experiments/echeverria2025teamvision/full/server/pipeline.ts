import fs from 'node:fs';
import { detectSpeechActivity } from './vad.ts';
import { pickAsrProvider, transcribe } from './asr.ts';
import { assignSpeechCodes } from './codes.ts';
import { loadSession, sessionFile, updateSession, writeJson } from './store.ts';
import type { Utterance } from './types.ts';

const running = new Set<string>();

/**
 * Data processing after the simulation:
 *  process 3: tool_1 extract (VAD)            audio_streams_1* → speech_activity_1
 *  process 7: model_1 translate (ASR)         audio_streams_1* → transcripts_1*
 *             model_2 assign (codes)          transcripts_1* → + speech_codes_1*
 * Processes 4–6 and the tool_2 steps of 7 are computed on demand per interval (analytics.ts).
 */
export async function runProcessing(id: string, notify: () => void): Promise<void> {
  if (running.has(id)) return;
  running.add(id);
  const set = (fn: Parameters<typeof updateSession>[1]) => {
    updateSession(id, fn);
    notify();
  };
  try {
    const s = loadSession(id);
    const streams = s.audioStudents.map((student) => ({ student, path: sessionFile(id, `audio/${student}.wav`) })).filter((x) => fs.existsSync(x.path));

    set((s) => {
      s.processing = { vad: 'running', asr: 'pending', coding: 'pending', message: 'Detecting speech activity…' };
    });
    const speech = detectSpeechActivity(streams);
    writeJson(id, 'speech_activity.json', speech);
    set((s) => {
      s.processing.vad = 'done';
      s.processing.asr = 'running';
      s.processing.message = `Found ${speech.length} speech segments. Transcribing…`;
    });

    const provider = pickAsrProvider();
    if (!provider) throw new Error('DEBRIEF_ASR=whisper but whisper is not installed');
    let utterances: Utterance[] = [];
    for (const st of streams) utterances.push(...(await transcribe(st, speech, provider)));
    utterances.sort((a, b) => a.start - b.start);
    writeJson(id, 'transcripts.json', utterances);
    set((s) => {
      s.processing.asr = 'done';
      s.processing.asrProvider = provider;
      s.processing.coding = 'running';
      s.processing.codingProgress = { done: 0, total: utterances.length };
      s.processing.message = `Coding ${utterances.length} utterances with the language classifier…`;
    });

    const speakers = Object.fromEntries(s.students.map((x) => [x.id, `${x.name} (${x.role})`]));
    const { coded, invalid } = await assignSpeechCodes(utterances, speakers, (done, total) =>
      set((s) => {
        s.processing.codingProgress = { done, total };
      }),
    );
    utterances = coded;
    writeJson(id, 'transcripts.json', utterances);
    set((s) => {
      s.processing.coding = 'done';
      s.processing.invalidCodes = invalid;
      s.processing.message = invalid ? `${invalid} utterances could not be coded (left uncoded).` : 'Analysis complete.';
    });
  } catch (e) {
    set((s) => {
      for (const k of ['vad', 'asr', 'coding'] as const) if (s.processing[k] === 'running' || s.processing[k] === 'pending') s.processing[k] = 'error';
      s.processing.message = `Processing failed: ${(e as Error).message}`;
    });
  } finally {
    running.delete(id);
  }
}

export const isRunning = (id: string) => running.has(id);
