// Deterministic tool steps (tool_1, tool_2, tool_3).
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import type { Comment, Frame, Panel, Persona, PersonaScore, Transcript } from './types.ts';

function run(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(`ffmpeg failed (${code}): ${err.slice(-400)}`))));
  });
}

const FFMPEG = (ffmpegPath as unknown as string) || 'ffmpeg';

/** Read the duration from ffmpeg's stderr banner (no ffprobe available). */
export async function probeDuration(videoPath: string): Promise<number> {
  const out = await new Promise<string>((resolve) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-i', videoPath]);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', () => resolve(err));
    p.on('error', () => resolve(''));
  });
  const m = out.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}

export function hasAudioStream(banner: string) {
  return /Stream #.*Audio:/.test(banner);
}

/** tool_1 decompose: video → frames* + audio */
export async function decomposeVideo(videoPath: string, outDir: string, maxFrames: number) {
  const duration = await probeDuration(videoPath);
  const n = Math.max(1, Math.min(maxFrames, Math.ceil(duration / 5) || 1)); // ~1 frame / 5 s, capped
  const frames: Frame[] = [];
  for (let i = 0; i < n; i++) {
    const t = duration > 0 ? (duration * (i + 0.5)) / n : 0;
    const file = `frame_${String(i).padStart(2, '0')}.jpg`;
    await run(FFMPEG, ['-y', '-ss', t.toFixed(2), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', path.join(outDir, file)]);
    if (fs.existsSync(path.join(outDir, file))) frames.push({ index: frames.length, time: t, file });
  }
  let audio: string | null = 'audio.wav';
  try {
    await run(FFMPEG, ['-y', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 'wav', path.join(outDir, audio)]);
  } catch {
    audio = null; // video without an audio track
  }
  return { duration, frames, audio };
}

/** tool_1 compose: frames* + transcript → panel_dialogues* (each frame with the speech in its time window). */
export function composePanels(frames: Frame[], transcript: Transcript, duration: number): Panel[] {
  return frames.map((frame, i) => {
    const start = i === 0 ? 0 : (frames[i - 1].time + frame.time) / 2;
    const end = i === frames.length - 1 ? Math.max(duration, frame.time) : (frame.time + frames[i + 1].time) / 2;
    const dialogue = transcript.segments
      .filter((s) => s.end > start && s.start < end)
      .map((s) => s.text.trim())
      .join(' ');
    return { index: i, frame, start, end, dialogue };
  });
}

export function cosine(a: number[], b: number[]) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** tool_2 match: keyword_embedding + persona_embeddings* → persona_scores* */
export function matchPersonas(keywordEmbedding: number[], personaEmbeddings: number[][], personas: Persona[]): PersonaScore[] {
  return personas.map((p, i) => ({ personaId: p.id, score: cosine(keywordEmbedding, personaEmbeddings[i]) }));
}

/** tool_2 select: persona_scores* → selected_personas* (top-K by score) */
export function selectPersonas(scores: PersonaScore[], personas: Persona[], topK: number): Persona[] {
  const byId = new Map(personas.map((p) => [p.id, p]));
  return [...scores]
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((s) => byId.get(s.personaId)!)
    .filter(Boolean);
}

/** Small seeded PRNG so tool_3 select is deterministic for a given run id. */
export function seededRandom(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * tool_3 select: primary_comments* → selected_primary_comments* + thread_personas*
 * Picks the most-liked primary comments to receive threads and, for each, other selected personas to reply.
 */
export function selectThreads(primary: Comment[], selected: Persona[], threads: number, repliesPerThread: number, seed: string) {
  const rnd = seededRandom(seed);
  const chosen = [...primary].sort((a, b) => b.likes - a.likes).slice(0, Math.min(threads, primary.length));
  const threadPersonas: Record<string, string[]> = {};
  for (const c of chosen) {
    const others = selected.filter((p) => p.id !== c.personaId);
    const shuffled = others.map((p) => ({ p, r: rnd() })).sort((a, b) => a.r - b.r).map((x) => x.p.id);
    const k = Math.max(1, Math.min(repliesPerThread, shuffled.length, 1 + Math.floor(rnd() * repliesPerThread)));
    threadPersonas[c.id] = shuffled.slice(0, k);
  }
  return { selected_primary_comments: chosen.map((c) => c.id), thread_personas: threadPersonas };
}

export function newComment(fields: Omit<Comment, 'id' | 'createdAt' | 'likes'> & { likes?: number }): Comment {
  return { id: randomUUID().slice(0, 8), createdAt: new Date().toISOString(), likes: fields.likes ?? 0, ...fields };
}

/** tool_3 compose: primary_comments* + thread_comments* → comments (tree as parent-linked nodes) */
export function composeComments(primary: Comment[], thread: Comment[]): Comment[] {
  const ids = new Set(primary.map((c) => c.id));
  const valid = thread.filter((c) => c.parentId && ids.has(c.parentId));
  return [...[...primary].sort((a, b) => b.likes - a.likes), ...valid];
}

/** tool_3 compose (process 2): attach the creator's reply and the generated reply under the selected thread. */
export function addReply(comments: Comment[], userReply: Comment, generated: Comment): Comment[] {
  return [...comments, userReply, generated];
}

/** tool_3 compose (process 3): comments_1 + persona_comment → comments_2 */
export function addTopLevel(comments: Comment[], c: Comment): Comment[] {
  return [c, ...comments];
}

/** Thread root of a comment (replies are flat under one top-level comment). */
export function threadRoot(comments: Comment[], id: string): Comment | undefined {
  let c = comments.find((x) => x.id === id);
  while (c && c.parentId) c = comments.find((x) => x.id === c!.parentId);
  return c;
}
