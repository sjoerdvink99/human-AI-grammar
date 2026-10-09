// Model steps of the design. One prompt per operation, built only from the
// representations present in the state before the step.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { callModel, extractJson } from './llm';
import {
  FEATURE_NAMES,
  GenerateAdjust,
  MODIFIED_VAE,
  N_FEATURES,
  TrainingStats,
  VaeWeights,
  validateAdjust,
  validateWeights,
} from '../src/lib/decoder';

async function withImages<T>(images: Record<string, string>, fn: (dir: string, files: Record<string, string>) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    const files: Record<string, string> = {};
    for (const [name, dataUrl] of Object.entries(images)) {
      const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      const file = path.join(dir, `${name}.png`);
      await writeFile(file, Buffer.from(b64, 'base64'));
      files[name] = file;
    }
    return await fn(dir, files);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const fmt = (xs: number[]) => '[' + xs.map((x) => x.toFixed(3)).join(', ') + ']';

/** Retry once with the validation error appended when the output is invalid. */
async function callValidated<T>(prompt: string, dir: string, validate: (raw: any) => T): Promise<{ value: T; costUsd?: number; attempts: number }> {
  let lastErr = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const p = lastErr ? `${prompt}\n\nYour previous answer was rejected: ${lastErr}. Answer again with valid JSON only.` : prompt;
    const res = await callModel({ prompt: p, imageDir: dir });
    try {
      return { value: validate(extractJson(res.text)), costUsd: res.costUsd, attempts: attempt };
    } catch (e: any) {
      lastErr = e.message;
    }
  }
  throw new Error(`model output failed validation: ${lastErr}`);
}

// ---------------------------------------------------------------------------
// Process 1 — [model train]
// (modified_vae + training_images* + reference_heightfields*) → vae_weights

export interface TrainRequest {
  pairs: { name: string; texture: string; height: string }[]; // PNG data URLs
  stats: TrainingStats;
}

export async function trainHeightfieldDecoder(req: TrainRequest) {
  const MAX_IMAGES = 6;
  const shown = req.pairs.slice(0, MAX_IMAGES);
  const images: Record<string, string> = {};
  shown.forEach((p, i) => {
    images[`pair${i}_texture`] = p.texture;
    images[`pair${i}_height`] = p.height;
  });
  return withImages(images, async (dir, files) => {
    const pairLines = shown
      .map((p, i) => `- pair ${i} "${p.name}": texture ${files[`pair${i}_texture`]} | reference heightfield ${files[`pair${i}_height`]} | feature correlations with height ${fmt(req.stats.correlations[i] ?? [])}`)
      .join('\n');
    const prompt = `You are fine-tuning the decoder of an image-to-heightfield autoencoder used to give 3D-printed models tactile surface relief that matches a texture photo.

DECODER (modified_vae):
name: ${MODIFIED_VAE.name}
features (in order): ${FEATURE_NAMES.join(', ')}
formula: ${MODIFIED_VAE.formula}
${MODIFIED_VAE.notes}
In reference heightfields white = raised, black = recessed.

TRAINING DATA (${req.stats.pairs} pairs of texture photos and reference heightfields). Use the Read tool to look at the image files:
${pairLines}
${req.pairs.length > shown.length ? `(${req.pairs.length - shown.length} further pairs are summarised only by the statistics below.)` : ''}

STATISTICS computed over all pairs:
mean Pearson correlation of each feature with the reference height: ${fmt(req.stats.meanCorrelation)}
least-squares linear probe weights: ${fmt(req.stats.probeWeights)}

TASK: Choose decoder weights that generalise to new texture photos — not only these pairs. Consider how often light vs dark regions are raised in the examples, how much fine detail vs coarse shape matters, and whether edges correspond to grooves. Keep weights in [-3, 3].

Reply with JSON only, no prose outside it:
{"weights": [${N_FEATURES} numbers in feature order], "gamma": number 0.3-3, "smoothing": integer 0-6, "rationale": "one or two sentences"}`;
    const { value, costUsd, attempts } = await callValidated(prompt, dir, validateWeights);
    const weights: VaeWeights = { ...value, trainedOn: req.pairs.length, updatedAt: new Date().toISOString() };
    return { weights, costUsd, attempts };
  });
}

// ---------------------------------------------------------------------------
// Processes 2 & 3 — [model generate]~
// (texture_prompt + vae_weights) → heightfield (as decoding parameters; decoded in src/lib/decoder.ts)

export interface GenerateRequest {
  texture: string; // PNG data URL of texture_prompt / segment_prompt
  weights: VaeWeights;
  variation?: number; // incremented on "Regenerate"
}

export async function generateHeightfield(req: GenerateRequest): Promise<{ adjust: GenerateAdjust; costUsd?: number; attempts: number }> {
  return withImages({ texture: req.texture }, async (dir, files) => {
    const prompt = `You generate a grayscale heightfield (white = raised, black = recessed) from a texture photo so that a 3D-printed surface feels like the material shown.

The heightfield is produced by a fine-tuned decoder:
features (in order): ${FEATURE_NAMES.join(', ')}
formula: ${MODIFIED_VAE.formula}
trained vae_weights: ${fmt(req.weights.weights)}, gamma ${req.weights.gamma.toFixed(2)}, smoothing ${req.weights.smoothing}
${req.weights.rationale ? `training note: ${req.weights.rationale}` : ''}

Use the Read tool to look at the texture image: ${files.texture}

Decide, for THIS texture, how its physical relief relates to its appearance: which parts are physically raised (e.g. bricks vs mortar, stones vs gaps, threads vs gaps, scales vs seams), whether the trained mapping must be inverted (invert=true if raised parts appear DARKER than recessed parts), and how sharp or smooth the relief should feel. Express it as per-feature gains (multipliers on the trained weights, 0-3; 1 = unchanged), contrast, gamma and smoothing.
${req.variation ? `This is regeneration attempt ${req.variation}: propose a noticeably different but still plausible interpretation from a typical first answer.` : ''}

Reply with JSON only:
{"invert": boolean, "gains": [${N_FEATURES} numbers], "contrast": number 0.3-3, "gamma": number 0.3-3, "smoothing": integer 0-6, "rationale": "one sentence describing what is raised"}`;
    const { value, costUsd, attempts } = await callValidated(prompt, dir, validateAdjust);
    return { adjust: value, costUsd, attempts };
  });
}
