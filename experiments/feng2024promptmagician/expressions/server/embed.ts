// model_2 translate: a cross-modal encoder. Text (prompts, evaluation texts) and images (SVG)
// are scored on the same fixed semantic axes, giving vectors in one joint space.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callModel, parseJsonReply } from './model.js';

export const AXES = [
  // subject
  'person or portrait', 'animal', 'fantasy creature or monster', 'natural landscape', 'city or architecture',
  'interior room', 'vehicle or machine or robot', 'outer space or cosmic', 'ocean or water', 'plants or flowers',
  'food or still-life object',
  // style / medium
  'photorealistic', 'digital painting or concept art', 'oil painting or classical art', 'watercolor',
  'anime or manga', 'cartoon or flat illustration', '3d render', 'pixel art', 'abstract or geometric',
  'sketch or line art', 'surreal or dreamlike', 'minimalist',
  // mood
  'dark or gloomy', 'bright or cheerful', 'serene or calm', 'dramatic or epic', 'mysterious', 'whimsical or cute',
  'horror or creepy',
  // color & light
  'warm colors', 'cool colors', 'vibrant saturated colors', 'muted or pastel colors', 'monochrome',
  'neon or glowing light', 'sunset or golden hour', 'night', 'cinematic lighting',
  // composition & quality
  'highly detailed or intricate', 'simple composition', 'close-up', 'wide shot or panorama', 'symmetry',
  // genre
  'science fiction or futuristic', 'fantasy or medieval', 'cyberpunk or steampunk', 'beautiful or aesthetic',
] as const;
export const DIM = AXES.length;

const CACHE_DIR = path.resolve('data/cache');
const CACHE_FILE = path.join(CACHE_DIR, 'embeddings.json');
let cache: Record<string, number[]> | null = null;

function loadCache() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    cache = {};
  }
  return cache!;
}
let saveTimer: NodeJS.Timeout | null = null;
function saveCache() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
  }, 500);
}

export function hashKey(kind: 'text' | 'image', content: string) {
  return kind + ':' + crypto.createHash('sha1').update(content).digest('hex');
}

/** Seed precomputed vectors (e.g. database embeddings shipped with diffusiondb). */
export function primeCache(entries: Record<string, number[]>) {
  Object.assign(loadCache(), entries);
}

const SYSTEM = `You are a multimodal encoder. You map each input (a text-to-image prompt, a short text, or an SVG image given as source code) to scores on fixed semantic axes so that texts and images live in the same space.
For every input, rate how strongly each axis applies to what the input depicts or asks for, as an integer 1-10. Omit axes that do not apply (they count as 0); usually 5-15 axes apply. For SVG images, judge what the rendered picture would look like, not the code.
Reply with JSON only, keys are axis numbers: {"items":[{"id":"<id>","scores":{"0":8,"11":5}}]}`;

function axisList() {
  return AXES.map((a, i) => `${i}. ${a}`).join('\n');
}

/** Accepts the sparse {axisIndex: score} form (or a full-length array) and returns a dense vector. */
export function validate(v: unknown): number[] | null {
  const clamp = (x: unknown) => Math.max(0, Math.min(10, Number(x) || 0));
  if (Array.isArray(v)) return v.length === DIM ? v.map(clamp) : null;
  if (!v || typeof v !== 'object') return null;
  const out = new Array(DIM).fill(0);
  let any = false;
  for (const [k, x] of Object.entries(v)) {
    const i = Number(k);
    if (Number.isInteger(i) && i >= 0 && i < DIM) { out[i] = clamp(x); any = true; }
  }
  return any ? out : null;
}

async function embedBatch(kind: 'text' | 'image', items: { id: string; content: string }[]) {
  const body = items
    .map((it) => (kind === 'text' ? `[${it.id}] TEXT: ${it.content}` : `[${it.id}] SVG IMAGE:\n${it.content}`))
    .join('\n\n');
  const prompt = `Axes (${DIM}):\n${axisList()}\n\nInputs:\n${body}\n\nReturn scores for all ${items.length} inputs, ids in brackets.`;
  const text = await callModel({ role: 'model_2', system: SYSTEM, prompt });
  const parsed = parseJsonReply<{ items: { id: string; scores: unknown }[] }>(text);
  const result: Record<string, number[]> = {};
  for (const r of parsed.items ?? []) {
    const v = validate(r.scores);
    if (v) result[String(r.id)] = v;
  }
  return result;
}

/** Embeds many inputs of one kind with caching, batching, and one retry for missing items. */
export async function embed(kind: 'text' | 'image', contents: string[], batchSize = kind === 'text' ? 20 : 4) {
  const c = loadCache();
  const keys = contents.map((x) => hashKey(kind, x));
  const missing = [...new Set(keys.map((k, i) => (c[k] ? -1 : i)).filter((i) => i >= 0).map((i) => keys[i]))]
    .map((k) => ({ id: k.slice(-8), key: k, content: contents[keys.indexOf(k)] }));

  for (let attempt = 0; attempt < 3 && missing.some((m) => !c[m.key]); attempt++) {
    const todo = missing.filter((m) => !c[m.key]);
    const size = attempt === 2 ? 1 : batchSize; // last attempt: one input per call
    const batches: (typeof todo)[] = [];
    for (let i = 0; i < todo.length; i += size) batches.push(todo.slice(i, i + size));
    await Promise.all(
      batches.map(async (b) => {
        try {
          const res = await embedBatch(kind, b.map((m) => ({ id: m.id, content: m.content })));
          for (const m of b) if (res[m.id]) c[m.key] = res[m.id];
          const lost = b.filter((m) => !res[m.id]).length;
          if (lost) console.warn(`[embed] ${lost}/${b.length} items missing or invalid in reply`);
        } catch (e) {
          console.warn('[embed] batch failed:', (e as Error).message);
        }
      }),
    );
  }
  saveCache();
  return keys.map((k) => {
    if (!c[k]) throw new Error('embedding failed for an input after retries');
    return c[k];
  });
}

export const embedTexts = (texts: string[]) => embed('text', texts);
export const embedImages = (svgs: string[]) => embed('image', svgs);
