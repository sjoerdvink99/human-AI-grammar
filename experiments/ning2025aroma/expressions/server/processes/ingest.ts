// Process 1: video_recipe → transcript + recipe_audio → keyframes* → visual_descriptions* → sound_descriptions* → recipe_knowledge
import fs from 'node:fs';
import path from 'node:path';
import { callModel, obj, str } from '../llm';
import { SYSTEM } from '../prompts';
import { recipeDir, updateStatus, getStatus } from '../store';
import { transcribeRecipe } from '../asr';
import { computeAudioFeatures } from '../audioFeatures';
import { composeRecipeKnowledge, fmt } from '../retrieve';
import type { AudioWindowFeatures, Keyframe, SoundDescription, TranscriptChunk, VisualDescription } from '../../shared/types';

/** tool_1 extract (server half): recipe_audio PCM → transcript; also features of recipe_audio for model_2 */
export async function extractTranscript(recipeId: string, pcm: Float32Array) {
  updateStatus(recipeId, { stage: 'transcribing', message: 'Transcribing speech (Whisper)…' });
  const transcript = await transcribeRecipe(pcm);
  const audioFeatures = computeAudioFeatures(pcm, transcript);
  const duration = pcm.length / 16000;
  fs.writeFileSync(path.join(recipeDir(recipeId), 'duration.txt'), String(duration));
  const s = getStatus(recipeId)!;
  updateStatus(recipeId, {
    transcript,
    audioFeatures,
    stage: s.keyframes ? s.stage : 'waiting_for_keyframes',
    message: s.keyframes ? s.message : 'Transcript ready; waiting for keyframes…',
  });
}

/** model_1 extract~: keyframes* → visual_descriptions* (batched, one description per keyframe) */
export async function describeKeyframes(recipeId: string, keyframes: Keyframe[], title: string): Promise<VisualDescription[]> {
  const dir = path.join(recipeDir(recipeId), 'keyframes');
  const batches: Keyframe[][] = [];
  for (let i = 0; i < keyframes.length; i += 4) batches.push(keyframes.slice(i, i + 4));
  let done = 0;
  updateStatus(recipeId, { progress: { done, total: keyframes.length } });
  const results = await Promise.all(
    batches.map(async (batch) => {
      const files = batch.map((k) => path.join(dir, `${k.index}.jpg`));
      const listing = batch.map((k, i) => `- keyframe ${k.index} at ${fmt(k.time)}: ${files[i]}`).join('\n');
      let out: { index: number; description: string }[];
      try {
        out = await callModel({
          role: 'model_1',
          operation: 'extract',
          system: SYSTEM.model_1,
          prompt:
            `These are keyframes from the recipe video "${title}".\n${listing}\n\n` +
            'For each keyframe, write one or two sentences describing the cooking action, ingredients, tools and food state visible. ' +
            'Return exactly one entry per keyframe index.',
          images: files,
          schema: {
            type: 'object',
            properties: {
              descriptions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { index: { type: 'integer' }, description: { type: 'string' } },
                  required: ['index', 'description'],
                },
              },
            },
            required: ['descriptions'],
          },
          validate: (v) => {
            const arr = obj(v).descriptions;
            if (!Array.isArray(arr)) throw new Error('descriptions missing');
            const items = arr.map((d) => ({ index: Number(obj(d).index), description: str(obj(d).description, 'description') }));
            for (const k of batch) if (!items.some((d) => d.index === k.index)) throw new Error(`keyframe ${k.index} not described`);
            return items;
          },
        });
      } catch (e) {
        out = batch.map((k) => ({ index: k.index, description: `(description failed: ${(e as Error).message})` }));
      }
      done += batch.length;
      const visualDescriptions = [...(getStatus(recipeId)!.visualDescriptions ?? [])];
      for (const k of batch) {
        visualDescriptions.push({ keyframe: k.index, time: k.time, description: out.find((d) => d.index === k.index)!.description });
      }
      visualDescriptions.sort((a, b) => a.keyframe - b.keyframe);
      updateStatus(recipeId, { progress: { done, total: keyframes.length }, visualDescriptions });
      return batch.map((k) => visualDescriptions.find((d) => d.keyframe === k.index)!);
    }),
  );
  return results.flat().sort((a, b) => a.keyframe - b.keyframe);
}

/** model_2 extract~: recipe_audio (as acoustic features) + transcript → sound_descriptions* */
export async function describeSounds(features: AudioWindowFeatures[], transcript: TranscriptChunk[], title: string): Promise<SoundDescription[]> {
  if (!features.length) return [];
  const table = features
    .map((f) => {
      const said = transcript.filter((c) => c.start < f.end && c.end > f.start).map((c) => c.text).join(' ');
      return `window ${f.window} (${fmt(f.start)}–${fmt(f.end)}): loudness ${f.rmsDb} dBFS, zero-crossing ${f.zeroCrossingRate}, centroid ${f.spectralCentroidHz} Hz, flatness ${f.spectralFlatness}, >4kHz energy ${f.highBandRatio}, onsets/s ${f.onsetsPerSecond}, speech ${f.hasSpeech ? 'yes' : 'no'}${said ? ` — said: "${said.slice(0, 200)}"` : ''}`;
    })
    .join('\n');
  try {
    return await callModel({
      role: 'model_2',
      operation: 'extract',
      system: SYSTEM.model_2,
      prompt:
        `Acoustic measurements of the recipe video "${title}" per window. Noise-like sounds such as sizzling or running water show high flatness and ` +
        `high >4kHz energy; chopping shows regular onsets; silence is below about -50 dBFS.\n\n${table}\n\n` +
        'For each window, describe in one short phrase (at most 15 words) the likely non-speech kitchen sounds and what they suggest about the cooking (e.g. "steady sizzling — pan is hot").',
      schema: {
        type: 'object',
        properties: {
          sounds: {
            type: 'array',
            items: { type: 'object', properties: { window: { type: 'integer' }, description: { type: 'string' } }, required: ['window', 'description'] },
          },
        },
        required: ['sounds'],
      },
      validate: (v) => {
        const arr = obj(v).sounds;
        if (!Array.isArray(arr)) throw new Error('sounds missing');
        return features.map((f) => {
          const d = arr.find((x) => Number(obj(x).window) === f.window);
          return { window: f.window, start: f.start, end: f.end, description: d ? str(obj(d).description, 'description') : '(no description)' };
        });
      },
    });
  } catch (e) {
    return features.map((f) => ({ window: f.window, start: f.start, end: f.end, description: `(sound description failed: ${(e as Error).message})` }));
  }
}

/** Runs model_1, model_2 and tool_1 compose once transcript and keyframes are both present. */
const finishing = new Set<string>();
export async function finishIngest(recipeId: string) {
  const s = getStatus(recipeId)!;
  if (!s.transcript || !s.keyframes || !s.audioFeatures) return;
  if (finishing.has(recipeId) || s.stage === 'ready') return;
  finishing.add(recipeId);
  try {
    updateStatus(recipeId, { stage: 'describing_visuals', message: `Describing ${s.keyframes.length} keyframes (model_1)…`, visualDescriptions: [] });
    const visual = await describeKeyframes(recipeId, s.keyframes, s.title);
    updateStatus(recipeId, { stage: 'describing_sounds', message: 'Describing sounds (model_2)…', progress: undefined });
    const sounds = await describeSounds(s.audioFeatures, s.transcript, s.title);
    updateStatus(recipeId, { stage: 'composing', message: 'Composing recipe knowledge…', soundDescriptions: sounds });
    const duration = Number(fs.readFileSync(path.join(recipeDir(recipeId), 'duration.txt'), 'utf8'));
    const knowledge = composeRecipeKnowledge({
      recipeId, title: s.title, videoUrl: s.videoUrl, duration,
      transcript: s.transcript, keyframes: s.keyframes, visual, sounds,
    });
    updateStatus(recipeId, { stage: 'ready', message: 'Recipe knowledge ready', knowledge });
  } catch (e) {
    updateStatus(recipeId, { stage: 'error', error: (e as Error).message });
  } finally {
    finishing.delete(recipeId);
  }
}
