// P7 model steps.
//   (r4: artifact audio)* -> [model_1 translate] -> (r13: artifact language)*
//   -> [model_2 assign] -> (r13)* + (r14: label categorical)*
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { callModel, extractJson } from './llm.ts';
import { DIALOGUE_ACTS, type AudioTrack, type DialogueAct, type Utterance, type UtteranceLabel } from '../shared/types.ts';

const run = promisify(execFile);

// ---------- model_1 translate: speech -> text ----------
// The Claude CLI cannot take audio, so speech-to-text is its own swappable provider:
//   1. a local `whisper` CLI (openai-whisper) when installed, or TRANSCRIBER=whisper
//   2. a sidecar transcript uploaded with the audio (<stem>.json / .srt / .vtt)

async function hasWhisper(): Promise<boolean> {
  if (process.env.TRANSCRIBER === 'sidecar') return false;
  try {
    await run('which', ['whisper']);
    return true;
  } catch {
    return false;
  }
}

function parseTimestamp(s: string): number {
  const m = s.trim().replace(',', '.').split(':').map(Number);
  return m.length === 3 ? m[0] * 3600 + m[1] * 60 + m[2] : m[0] * 60 + m[1];
}

export function parseTranscript(text: string, kind: 'json' | 'srt' | 'vtt'): { start: number; end: number; text: string }[] {
  if (kind === 'json') {
    const j = JSON.parse(text) as unknown;
    const arr = Array.isArray(j) ? j : (j as { segments?: unknown[] }).segments;
    if (!Array.isArray(arr)) throw new Error('Transcript JSON must be an array or {segments: [...]}');
    return arr.map((s) => {
      const seg = s as { start: number; end: number; text: string };
      return { start: Number(seg.start), end: Number(seg.end), text: String(seg.text).trim() };
    });
  }
  const blocks = text.replace(/\r/g, '').split(/\n\s*\n/);
  const out: { start: number; end: number; text: string }[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter(Boolean);
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [a, z] = lines[ti].split('-->');
    out.push({ start: parseTimestamp(a), end: parseTimestamp(z.trim().split(' ')[0]), text: lines.slice(ti + 1).join(' ').trim() });
  }
  return out;
}

export async function transcribe(track: AudioTrack, audioDir: string): Promise<{ utterances: Utterance[]; provider: string }> {
  let segments: { start: number; end: number; text: string }[];
  let provider: string;
  if (await hasWhisper()) {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisper-'));
    await run('whisper', [path.join(audioDir, track.file), '--output_format', 'json', '--output_dir', outDir, '--language', 'en'], {
      maxBuffer: 64 * 1024 * 1024,
    });
    const jf = fs.readdirSync(outDir).find((f) => f.endsWith('.json'));
    if (!jf) throw new Error('whisper produced no JSON');
    segments = parseTranscript(fs.readFileSync(path.join(outDir, jf), 'utf8'), 'json');
    provider = 'whisper CLI';
  } else if (track.transcriptFile) {
    const ext = path.extname(track.transcriptFile).slice(1).toLowerCase() as 'json' | 'srt' | 'vtt';
    segments = parseTranscript(fs.readFileSync(path.join(audioDir, track.transcriptFile), 'utf8'), ext);
    provider = 'sidecar transcript';
  } else {
    throw new Error(
      `No speech-to-text provider for ${track.participant}: install the "whisper" CLI or upload a sidecar transcript (${track.participant}.json/.srt/.vtt).`,
    );
  }
  const utterances = segments
    .filter((s) => s.text && Number.isFinite(s.start) && Number.isFinite(s.end))
    .map((s, i) => ({
      id: `${track.participant}-${i}`,
      participant: track.participant,
      start: +s.start.toFixed(2),
      end: +Math.max(s.end, s.start).toFixed(2),
      text: s.text,
    }));
  return { utterances, provider };
}

// ---------- model_2 assign: utterance -> dialogue act ----------

const ASSIGN_SYSTEM = `You are a dialogue-act annotator for transcripts of recorded team sessions.
Assign exactly one dialogue act to each utterance from this fixed set:
- question: asks for information, confirmation, or action
- instruction: directs someone to do something (commands, requests, task allocation)
- information: shares facts, status, observations, or plans
- acknowledgement: confirms receipt or agreement ("ok", "got it", "yes", "copy that")
- social: greetings, thanks, encouragement, jokes, or other relationship talk
- other: anything that fits none of the above
Use the neighbouring utterances as context. Reply with JSON only: {"labels":[{"id":"<utterance id>","act":"<act>"}]} covering every id given.`;

function buildAssignPrompt(batch: Utterance[]): string {
  const lines = batch.map((u) => `${u.id}\t[${u.start.toFixed(1)}s]\t${u.participant}: ${u.text}`);
  return `Utterances (id, time, speaker: text), in time order:\n${lines.join('\n')}`;
}

const isAct = (v: unknown): v is DialogueAct => typeof v === 'string' && (DIALOGUE_ACTS as readonly string[]).includes(v);

async function assignBatch(batch: Utterance[]): Promise<Map<string, DialogueAct>> {
  const reply = await callModel({ role: 'model_2 assign', system: ASSIGN_SYSTEM, prompt: buildAssignPrompt(batch) });
  const parsed = extractJson(reply) as { labels?: { id?: unknown; act?: unknown }[] };
  const m = new Map<string, DialogueAct>();
  for (const l of parsed.labels ?? []) {
    const act = typeof l.act === 'string' ? l.act.toLowerCase().trim() : l.act;
    if (typeof l.id === 'string' && isAct(act)) m.set(l.id, act);
  }
  return m;
}

/** Classify all utterances; the fixed category set is enforced here, not only in the prompt. */
export async function classifyUtterances(utterances: Utterance[], batchSize = 60): Promise<UtteranceLabel[]> {
  const sorted = [...utterances].sort((a, b) => a.start - b.start);
  const result = new Map<string, DialogueAct>();
  const batches: Utterance[][] = [];
  for (let i = 0; i < sorted.length; i += batchSize) batches.push(sorted.slice(i, i + batchSize));
  await Promise.all(
    batches.map(async (b) => {
      const m = await assignBatch(b);
      const missing = b.filter((u) => !m.has(u.id));
      if (missing.length) {
        // one retry for ids that were missing or carried an invalid label
        const retry = await assignBatch(missing).catch(() => new Map<string, DialogueAct>());
        retry.forEach((v, k) => m.set(k, v));
      }
      m.forEach((v, k) => result.set(k, v));
    }),
  );
  return sorted.map((u) =>
    result.has(u.id) ? { utteranceId: u.id, act: result.get(u.id)! } : { utteranceId: u.id, act: 'other', fallback: true },
  );
}
