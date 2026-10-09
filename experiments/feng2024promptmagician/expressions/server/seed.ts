// Builds the local diffusiondb table once: prompts and images via model_1, embeddings via model_2.
// Resumable: re-running only fills in what is missing.
//   npm run seed            (default 200 rows)
//   SEED_ROWS=80 npm run seed
import fs from 'node:fs';
import type { DbRow } from '../shared/types.js';
import { SAMPLERS } from '../shared/types.js';
import { callModel, parseJsonReply } from './model.js';
import { generateImage } from './generate.js';
import { embed } from './embed.js';
import { DB_EMB_FILE, DB_FILE, type DbEmbeddings } from './db.js';
import { mulberry32 } from './random.js';

const THEMES = [
  'portraits of people', 'cute animals', 'fantasy dragons and monsters', 'mountain and forest landscapes',
  'futuristic cyberpunk cities', 'cozy interiors', 'robots and mechs', 'outer space and planets', 'ocean and underwater',
  'flowers and gardens', 'food and still life', 'castles and medieval fantasy', 'surreal dreamscapes',
  'anime characters', 'horror and dark gothic', 'minimalist abstract art', 'steampunk machines', 'sunset beaches',
  'winter snow scenes', 'magical forests',
];
const N = Number(process.env.SEED_ROWS ?? 200);
const PER_THEME = Math.ceil(N / THEMES.length);
const rand = mulberry32(42);

function save(rows: DbRow[]) {
  fs.writeFileSync(DB_FILE, JSON.stringify(rows, null, 1));
}

// Typical DiffusionDB-like parameter distribution: cfg mostly around 7, a tail up to 20.
function sampleCfg() {
  const r = rand();
  if (r < 0.55) return 7;
  if (r < 0.75) return Math.round(4 + rand() * 6);
  return Math.round(10 + rand() * 10);
}

async function seedPrompts(): Promise<DbRow[]> {
  const existing: DbRow[] = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : [];
  if (existing.length >= N) return existing;
  console.log(`[seed] generating prompts for ${THEMES.length} themes`);
  const all = await Promise.all(
    THEMES.map(async (theme) => {
      const text = await callModel({
        role: 'model_1',
        system: 'You write prompts that people typed into a public Stable Diffusion server. Reply with JSON only.',
        prompt: `Write ${PER_THEME} varied text-to-image prompts about "${theme}", in the style of real Stable Diffusion community prompts: a subject phrase followed by comma-separated modifiers (art style, medium, lighting, color, quality tags like "highly detailed", "trending on artstation", "octane render", "4k", "digital art", "concept art", "cinematic lighting"). Do not use names of real people or real artists. Vary length (5-25 words) and modifiers. Reply as {"prompts":["..."]}.`,
      });
      return parseJsonReply<{ prompts: string[] }>(text).prompts.slice(0, PER_THEME);
    }),
  );
  const rows: DbRow[] = all.flat().slice(0, N).map((prompt, i) => ({
    id: `db${String(i).padStart(4, '0')}`,
    prompt: prompt.trim(),
    cfg: sampleCfg(),
    steps: [20, 30, 50, 50, 50, 80, 100][Math.floor(rand() * 7)],
    sampler: SAMPLERS[Math.floor(rand() * SAMPLERS.length)],
    seed: Math.floor(rand() * 4294967295),
    svg: '',
  }));
  save(rows);
  return rows;
}

async function seedImages(rows: DbRow[]) {
  const todo = rows.filter((r) => !r.svg);
  console.log(`[seed] generating ${todo.length} images`);
  let done = 0;
  await Promise.all(
    todo.map(async (r) => {
      try {
        r.svg = await generateImage(r.prompt, r, process.env.SEED_IMAGE_MODEL ?? 'haiku');
      } catch (e) {
        console.warn(`[seed] image ${r.id} failed: ${(e as Error).message}`);
      }
      if (++done % 10 === 0) { console.log(`[seed] images ${done}/${todo.length}`); save(rows); }
    }),
  );
  save(rows);
}

async function seedEmbeddings(rows: DbRow[]) {
  const ok = rows.filter((r) => r.svg);
  console.log(`[seed] embedding ${ok.length} prompts and images`);
  const emb: DbEmbeddings = fs.existsSync(DB_EMB_FILE)
    ? JSON.parse(fs.readFileSync(DB_EMB_FILE, 'utf8'))
    : { image: {}, prompt: {} };
  const needP = ok.filter((r) => !emb.prompt[r.id]);
  const needI = ok.filter((r) => !emb.image[r.id]);
  const [pv, iv] = await Promise.all([
    embed('text', needP.map((r) => r.prompt)),
    embed('image', needI.map((r) => r.svg)),
  ]);
  needP.forEach((r, i) => (emb.prompt[r.id] = pv[i]));
  needI.forEach((r, i) => (emb.image[r.id] = iv[i]));
  fs.writeFileSync(DB_EMB_FILE, JSON.stringify(emb));
}

const rows = await seedPrompts();
await seedImages(rows);
await seedEmbeddings(rows);
console.log(`[seed] done: ${rows.filter((r) => r.svg).length} rows`);
