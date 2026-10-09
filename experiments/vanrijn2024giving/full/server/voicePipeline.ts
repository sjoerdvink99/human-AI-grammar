// Voice pipeline for process 1:
//   [tool_1 translate]  voice_configs_1 → speaker_embeddings_1   (configToEmbedding)
//   [model translate]~  → speech_1                                (tts.synthesizeSpeech)
//   [tool_1 modify]     → voices_1                                (audiofx.applySpeedAndEffect)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { VoiceConfig } from '../shared/types.ts';
import { applySpeedAndEffect, decodeWav, encodeWav } from './audiofx.ts';
import { AUDIO_DIR } from './store.ts';
import { synthesizeSpeech } from './tts.ts';
import { configToEmbedding } from './embedding.ts';

const hash = (s: string) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const r2 = (x: number) => Math.round(x * 100) / 100;
const speechKey = (sentence: string, emb: number[]) => hash(`${sentence}|${emb.map(r2).join(',')}`);
const fileFor = (key: string) => path.join(AUDIO_DIR, `${key}.wav`);
export const urlFor = (key: string) => `/media/audio/${key}.wav`;

/** In-flight jobs so repeated requests reuse the same model call. */
const jobs = new Map<string, Promise<void>>();

async function ensureSpeech(sentence: string, embeddings: number[][]): Promise<string[]> {
  const keys = embeddings.map((e) => speechKey(sentence, e));
  const missing = embeddings.map((e, i) => ({ e, k: keys[i] })).filter(({ k }) => !fs.existsSync(fileFor(k)));
  const unique = [...new Map(missing.map((m) => [m.k, m])).values()];
  const todo = unique.filter((m) => !jobs.has(m.k));
  if (todo.length) {
    const batch = synthesizeSpeech(sentence, todo.map((m) => m.e)).then((audios) => {
      audios.forEach((a, i) => fs.writeFileSync(fileFor(todo[i].k), encodeWav(a)));
    });
    for (const m of todo) {
      const p = batch.finally(() => jobs.delete(m.k));
      p.catch(() => {});
      jobs.set(m.k, p);
    }
  }
  await Promise.all(unique.map((m) => jobs.get(m.k)));
  return keys;
}

/** Full pipeline for a set of configs; returns audio URLs of voices_1. */
export async function renderVoices(sentence: string, configs: VoiceConfig[]): Promise<string[]> {
  const embeddings = configs.map(configToEmbedding); // tool_1 translate
  const speechKeys = await ensureSpeech(sentence, embeddings); // model translate
  return configs.map((c, i) => {
    // tool_1 modify
    const k = hash(`${speechKeys[i]}|${r2(c.speed)}|${c.effect}`);
    if (!fs.existsSync(fileFor(k))) {
      const speech = decodeWav(fs.readFileSync(fileFor(speechKeys[i])));
      fs.writeFileSync(fileFor(k), encodeWav(applySpeedAndEffect(speech, c.speed, c.effect)));
    }
    return urlFor(k);
  });
}

/** Non-blocking variant used by polling UIs: starts the job and reports status. */
const renderJobs = new Map<string, { urls?: string[]; error?: string; promise: Promise<void> }>();
export function renderVoicesAsync(jobKey: string, sentence: string, configs: VoiceConfig[], retry = false) {
  let job = renderJobs.get(jobKey);
  if (!job || (job.error && retry)) {
    const j: { urls?: string[]; error?: string; promise: Promise<void> } = { promise: Promise.resolve() };
    j.promise = renderVoices(sentence, configs)
      .then((u) => void (j.urls = u))
      .catch((e) => {
        j.error = e instanceof Error ? e.message : String(e);
      });
    renderJobs.set(jobKey, j);
    job = j;
  }
  return { urls: job.urls ?? null, error: job.error ?? null };
}

