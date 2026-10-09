/**
 * Builds data/diffusiondb.json — a local, synthetic DiffusionDB-like table of
 * prompts and generation hyper-parameters (no download; deterministic seed).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { mulberry32 } from "../shared/tools/rng";
import type { DbRow } from "../shared/types";

const rng = mulberry32(20221010);
const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];
const pickN = <T,>(a: T[], n: number) => {
  const c = [...a], out: T[] = [];
  while (out.length < n && c.length) out.push(c.splice(Math.floor(rng() * c.length), 1)[0]);
  return out;
};

const subjects = [
  "a cat sitting on a windowsill", "a fox in a snowy forest", "an astronaut riding a horse", "a lighthouse on a rocky coast",
  "a cozy cabin in the mountains", "a futuristic city skyline", "a dragon flying over a castle", "a portrait of an old fisherman",
  "a bowl of ramen", "a samurai standing in the rain", "a koi pond with lotus flowers", "a steampunk airship",
  "a robot tending a garden", "an underwater coral reef", "a desert caravan at dusk", "a medieval market street",
  "a wolf howling at the moon", "a cyberpunk street at night", "a field of sunflowers", "a giant tree house",
  "an owl perched on a branch", "a space station orbiting a planet", "a cup of coffee on a wooden table", "a waterfall in a jungle",
  "a portrait of a young woman with freckles", "a red sports car on a highway", "a library full of floating books", "a whale swimming through clouds",
  "a snowy mountain peak", "a japanese temple in autumn", "a golden retriever puppy", "a haunted victorian house",
  "a hot air balloon over a valley", "a viking ship in a storm", "a mushroom village", "a knight in shining armor",
  "an alien landscape with two moons", "a bustling train station", "a bouquet of roses", "a phoenix rising from flames",
];
const styles = [
  "digital painting", "oil painting", "watercolor", "concept art", "photograph", "studio ghibli style", "pixel art",
  "low poly 3d render", "unreal engine", "anime style", "pencil sketch", "ukiyo-e", "art nouveau", "impressionism",
  "vaporwave", "isometric illustration", "matte painting", "cinematic still", "children's book illustration", "line art",
];
const modifiers = [
  "highly detailed", "trending on artstation", "8k", "sharp focus", "volumetric lighting", "golden hour", "soft lighting",
  "dramatic lighting", "intricate", "octane render", "bokeh", "pastel colors", "vibrant colors", "muted colors",
  "dark and moody", "cinematic lighting", "fantasy", "epic composition", "symmetrical", "minimalist", "wide angle",
  "foggy", "neon lights", "sunset", "night sky", "rim lighting", "hyperrealistic", "whimsical", "ethereal", "cute",
  "masterpiece", "4k wallpaper", "depth of field", "warm tones", "cool tones", "smooth", "elegant", "surreal",
];
const samplers = ["k_lms", "k_euler", "k_euler_ancestral", "ddim", "k_dpm_2"];

const rows: DbRow[] = [];
for (let i = 0; i < 240; i++) {
  const subject = subjects[i % subjects.length];
  const parts = [subject, pick(styles), ...pickN(modifiers, 2 + Math.floor(rng() * 4))];
  if (rng() < 0.25) parts.push(pick(styles));
  const g = 3 + rng() * 14;
  rows.push({
    id: `db${String(i).padStart(4, "0")}`,
    prompt: parts.join(", "),
    guidanceScale: Math.round(g * 2) / 2,
    seed: Math.floor(rng() * 2 ** 31),
    steps: pick([25, 30, 50, 50, 50, 75]),
    sampler: pick(samplers),
    width: 512,
    height: pick([512, 512, 512, 768]),
  });
}
mkdirSync("data", { recursive: true });
writeFileSync("data/diffusiondb.json", JSON.stringify(rows, null, 1));
console.log(`wrote ${rows.length} rows to data/diffusiondb.json`);
