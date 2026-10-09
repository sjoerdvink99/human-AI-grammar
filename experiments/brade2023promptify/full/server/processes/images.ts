/**
 * Server-side image collection (images_1 / images_2) with per-image caches for
 * model_4 embeddings and model_5 captions so they are computed once and carried forward.
 * Process 8 (generation), 9 (embedding), 13 (captions), 17 (removal).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { generateImage, captionImage } from '../providers/image.js';
import { clipEmbedImage } from '../providers/embeddings.js';
import type { GenerationSettings, ImageItem } from '../../shared/types.js';

export const IMAGE_DIR = path.resolve('data/images');
fs.mkdirSync(IMAGE_DIR, { recursive: true });

interface Entry {
  item: ImageItem;
  file: string;
  embedding?: Promise<number[]>;
  caption?: Promise<string>;
}

const images = new Map<string, Entry>();

export function listImages(): ImageItem[] {
  return [...images.values()].map((e) => e.item);
}

export function getEntry(id: string): Entry {
  const e = images.get(id);
  if (!e) throw new Error(`unknown image ${id}`);
  return e;
}

/** Run async tasks with limited concurrency (each model call is a CLI process). */
export async function mapLimit<T, R>(xs: T[], limit: number, f: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, xs.length) }, async () => {
      while (next < xs.length) {
        const i = next++;
        out[i] = await f(xs[i], i);
      }
    }),
  );
  return out;
}

export function checkSettings(s: Partial<GenerationSettings>): GenerationSettings {
  return {
    batchSize: Math.max(1, Math.min(8, Math.round(Number(s.batchSize) || 4))),
    aspect: (['square', 'landscape', 'portrait'] as const).includes(s.aspect as never) ? s.aspect! : 'square',
    variation: (['low', 'medium', 'high'] as const).includes(s.variation as never) ? s.variation! : 'medium',
    seed: Number.isFinite(Number(s.seed)) ? Math.floor(Number(s.seed)) : Math.floor(Math.random() * 1e6),
  };
}

/** model_3 generate~: a batch of images for the current prompt. Failed images are reported, not fatal. */
export async function generateBatch(prompt: string, negativePrompt: string, raw: Partial<GenerationSettings>) {
  const settings = checkSettings(raw);
  const seeds = Array.from({ length: settings.batchSize }, (_, i) => settings.seed + i);
  const errors: string[] = [];
  const results = await mapLimit(seeds, Number(process.env.IMAGE_CONCURRENCY ?? 4), async (seed) => {
    try {
      const { png } = await generateImage(prompt, negativePrompt, settings, seed);
      const id = crypto.randomUUID().slice(0, 8);
      const file = path.join(IMAGE_DIR, `${id}.png`);
      fs.writeFileSync(file, png);
      const item: ImageItem = {
        id,
        url: `/images/${id}.png`,
        prompt,
        negativePrompt,
        settings,
        seed,
        createdAt: Date.now(),
      };
      images.set(id, { item, file });
      return item;
    } catch (e) {
      errors.push((e as Error).message);
      return null;
    }
  });
  return { images: results.filter((x): x is ImageItem => !!x), errors };
}

/** model_4 translate (image tower), cached per image. */
export function imageEmbedding(id: string): Promise<number[]> {
  const e = getEntry(id);
  e.embedding ??= clipEmbedImage(fs.readFileSync(e.file));
  e.embedding.catch(() => (e.embedding = undefined));
  return e.embedding;
}

/** model_5 generate~ caption, cached per image. */
export function imageCaption(id: string): Promise<string> {
  const e = getEntry(id);
  e.caption ??= captionImage(e.file);
  e.caption.catch(() => (e.caption = undefined));
  return e.caption;
}

/** Process 17 tool_1 modify: remove unwanted images -> images_2. */
export function removeImages(ids: string[]): ImageItem[] {
  for (const id of ids) {
    const e = images.get(id);
    if (!e) continue;
    images.delete(id);
    fs.rm(e.file, () => {});
  }
  return listImages();
}
