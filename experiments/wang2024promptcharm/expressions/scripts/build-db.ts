// Builds server/data/diffusiondb.json: a bundled, synthetic sample of prompt-gallery entries
// (subject + comma-separated modifiers), standing in for a large public prompt dataset.
// Run: npx tsx scripts/build-db.ts
import { writeFileSync } from "node:fs";
import type { DbEntry } from "../shared/types.ts";

const SUBJECTS = [
  "a lighthouse on a cliff", "a cat wearing a crown", "an ancient library", "a futuristic city street",
  "a fox in a snowy forest", "portrait of an old fisherman", "a floating island", "a cozy cabin at night",
  "a dragon over the mountains", "a robot tending a garden", "a samurai under cherry blossoms",
  "an astronaut on a desert planet", "a steam train crossing a bridge", "a koi pond", "a witch's cottage",
  "a jellyfish in deep sea", "a market in marrakech", "a castle in the clouds", "a vintage car on route 66",
  "a hummingbird and flowers", "a giant tree house", "a knight in shining armor", "a submarine city",
  "a tea house in the rain", "a wolf howling at the moon",
];

const STYLE = ["digital art", "oil painting", "watercolor", "concept art", "illustration", "photorealistic",
  "3d render", "pixel art", "studio ghibli style", "anime", "matte painting", "pencil sketch", "low poly",
  "impressionism", "art nouveau", "vector art", "ukiyo-e"];
const ARTIST_LIKE = ["by greg rutkowski", "by alphonse mucha", "by makoto shinkai", "by artgerm",
  "by thomas kinkade", "by beeple", "by moebius", "by hayao miyazaki"];
const LIGHT = ["golden hour", "volumetric lighting", "cinematic lighting", "soft lighting", "dramatic lighting",
  "neon lights", "rim lighting", "moody", "sunset", "god rays"];
const QUALITY = ["highly detailed", "trending on artstation", "8k", "4k", "sharp focus", "intricate",
  "masterpiece", "octane render", "unreal engine", "hdr", "award winning"];
const MOOD = ["ethereal", "dreamy", "dark", "whimsical", "epic", "cozy", "cyberpunk", "fantasy", "pastel colors",
  "vibrant colors", "minimalist", "gothic", "steampunk", "vaporwave", "serene"];
const CAMERA = ["wide angle", "close up", "bokeh", "35mm", "aerial view", "symmetrical", "depth of field"];

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
}
const r = rng(42);
const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
const weighted = <T,>(a: T[]) => a[Math.floor(r() ** 1.8 * a.length)]; // skew to the front → realistic popularity

const entries: DbEntry[] = [];
for (let i = 0; i < 400; i++) {
  const mods = new Set<string>();
  mods.add(weighted(STYLE));
  if (r() < 0.45) mods.add(weighted(ARTIST_LIKE));
  if (r() < 0.7) mods.add(weighted(LIGHT));
  const q = 1 + Math.floor(r() * 3);
  for (let k = 0; k < q; k++) mods.add(weighted(QUALITY));
  if (r() < 0.8) mods.add(weighted(MOOD));
  if (r() < 0.35) mods.add(pick(CAMERA));
  entries.push({ id: `db-${i}`, prompt: [pick(SUBJECTS), ...mods].join(", "), seed: Math.floor(r() * 1e9) });
}
writeFileSync(new URL("../server/data/diffusiondb.json", import.meta.url), JSON.stringify(entries, null, 1));
console.log(`wrote ${entries.length} entries`);
