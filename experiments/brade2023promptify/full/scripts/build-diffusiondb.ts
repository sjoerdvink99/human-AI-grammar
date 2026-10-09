/**
 * Builds data/diffusiondb.json: a synthetic, DiffusionDB-shaped table (diffusiondb_1: artifact tabular).
 * The real DiffusionDB is not available offline; this deterministic generator produces community-style
 * prompts ("subject, modifier, modifier, …") with NSFW scores so that process 4 can filter and embed them.
 * Run: npm run corpus
 */
import fs from 'node:fs';
import path from 'node:path';
import { MODIFIER_CATEGORIES } from '../server/data/modifiers.js';

export interface DiffusionDbRow {
  prompt: string;
  seed: number;
  cfg: number;
  step: number;
  prompt_nsfw: number;
  image_nsfw: number;
}

const SUBJECTS = [
  'a lighthouse on a cliff', 'a fox in the snow', 'an astronaut riding a horse', 'a cozy cottage in the woods',
  'a dragon perched on a castle', 'a cat wearing a crown', 'a futuristic city at night', 'a floating island',
  'a robot tending a garden', 'an old library full of books', 'a sailing ship in a storm', 'a mountain lake at dawn',
  'a samurai under cherry blossoms', 'a whale swimming through clouds', 'a steampunk airship', 'a portrait of a queen',
  'a tiny mushroom village', 'a desert caravan at sunset', 'a wizard casting a spell', 'an underwater coral city',
  'a bustling night market', 'a knight in shining armor', 'a giant tree house', 'a field of sunflowers',
  'a train crossing a viaduct', 'an owl on a branch', 'a crystal cave', 'a jazz band in a smoky club',
  'a bowl of ramen', 'a vintage car on a coastal road', 'a greenhouse full of exotic plants', 'a polar bear on ice',
  'a cyberpunk street vendor', 'a medieval market square', 'a hummingbird and flowers', 'a ruined temple in a jungle',
  'a cup of coffee on a rainy window sill', 'a hot air balloon over hills', 'a deer in a misty forest',
  'a space station orbiting a planet', 'a girl reading under a tree', 'a lion with a flowing mane',
  'a snowy village at christmas', 'a koi pond', 'a phoenix rising from flames', 'a bicycle in amsterdam',
  'a submarine exploring the deep sea', 'a castle in the clouds', 'an octopus playing chess', 'a bonsai tree',
  'a carnival at dusk', 'a wolf howling at the moon', 'a cathedral interior', 'a lone tree on a hill',
  'a tea ceremony', 'a garden of glass flowers', 'a pirate treasure map', 'a bakery storefront',
  'a parrot in the rainforest', 'a frozen waterfall', 'a robot and a child', 'a portrait of an old sailor',
  'a lantern festival', 'a city park in autumn', 'a mermaid on a rock', 'a windmill in a tulip field',
];

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildRows(n: number, seed = 42): DiffusionDbRow[] {
  const rand = mulberry32(seed);
  const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)];
  const cats = Object.keys(MODIFIER_CATEGORIES);
  const rows: DiffusionDbRow[] = [];
  const seen = new Set<string>();
  while (rows.length < n) {
    const subject = pick(SUBJECTS);
    const nMods = Math.floor(rand() * 11); // 0..10 modifiers
    const mods = new Set<string>();
    while (mods.size < nMods) mods.add(pick(MODIFIER_CATEGORIES[pick(cats)]));
    const prompt = [subject, ...mods].join(', ');
    if (seen.has(prompt)) continue;
    seen.add(prompt);
    // NSFW scores are skewed low; a small fraction exceed common thresholds.
    rows.push({
      prompt,
      seed: Math.floor(rand() * 2 ** 31),
      cfg: pick([7, 7.5, 8, 10, 12]),
      step: pick([30, 50, 75]),
      prompt_nsfw: +(rand() ** 6).toFixed(4),
      image_nsfw: +(rand() ** 5).toFixed(4),
    });
  }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = buildRows(Number(process.argv[2] ?? 8000));
  const out = path.resolve('data/diffusiondb.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(rows));
  console.log(`wrote ${rows.length} rows to ${out}`);
}
