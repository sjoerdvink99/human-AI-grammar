// Builds server/data/diffusiondb.json: a seeded, synthetic corpus of DiffusionDB-style prompts.
// The real DiffusionDB is not available offline in this experiment. To use real data instead, replace
// the file with an array of {"id": string, "prompt": string} objects taken from DiffusionDB metadata.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

let seed = 20221011;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

const subjects = [
  "a cat sitting on a windowsill", "portrait of a young woman with red hair", "a lighthouse on a cliff at night",
  "a futuristic city skyline", "an astronaut riding a horse", "a cozy cabin in a snowy forest",
  "a dragon flying over mountains", "a bowl of ramen", "an old fisherman smoking a pipe",
  "a samurai standing in the rain", "a small robot watering plants", "a castle floating in the clouds",
  "a fox in an autumn forest", "a steampunk airship", "a mermaid under the sea", "a knight in shining armor",
  "a cyberpunk street market", "a giant tree house", "a wizard reading a spellbook", "a vintage car on a desert road",
  "a field of sunflowers", "a ballerina on stage", "a wolf howling at the moon", "an abandoned train station",
  "a hot air balloon over a valley", "a teapot shaped like a mushroom", "a portrait of an elderly man",
  "a sailing ship in a storm", "a japanese garden with a koi pond", "a medieval village market",
  "a cute corgi wearing sunglasses", "an owl perched on a branch", "a waterfall in a jungle",
  "a space station orbiting a planet", "a lion with a golden mane", "a girl holding an umbrella",
  "a bustling cafe in paris", "a crystal cave", "a monk meditating on a mountain", "a robot playing chess",
  "a tiger in tall grass", "a temple in the jungle", "a portrait of a warrior princess", "a frozen lake at dawn",
  "a cottage with a flower garden",
];

// [modifier, weight] — weights shape the frequency distribution mined by tool_2.
const modifiers: [string, number][] = [
  ["highly detailed", 30], ["trending on artstation", 28], ["digital painting", 22], ["concept art", 20],
  ["octane render", 16], ["unreal engine", 15], ["4k", 14], ["8k", 12], ["sharp focus", 18], ["intricate", 16],
  ["by greg rutkowski", 18], ["by alphonse mucha", 10], ["by artgerm", 9], ["by studio ghibli", 8],
  ["by makoto shinkai", 7], ["by wlop", 6], ["by james gurney", 5], ["by moebius", 5], ["by hayao miyazaki", 6],
  ["by thomas kinkade", 4], ["by beksinski", 4], ["by simon stalenhag", 5], ["by ross tran", 5],
  ["cinematic lighting", 16], ["volumetric lighting", 12], ["dramatic lighting", 10], ["soft lighting", 9],
  ["golden hour", 8], ["studio lighting", 7], ["rim lighting", 5], ["god rays", 5], ["neon lights", 6],
  ["oil painting", 12], ["watercolor", 10], ["pencil sketch", 6], ["ink drawing", 5], ["pixel art", 5],
  ["low poly", 4], ["vaporwave", 4], ["synthwave", 4], ["art nouveau", 6], ["impressionism", 5],
  ["ukiyo-e", 4], ["photorealistic", 12], ["hyperrealistic", 9], ["cinematic", 9], ["matte painting", 8],
  ["fantasy", 12], ["sci-fi", 8], ["dark fantasy", 6], ["whimsical", 5], ["epic composition", 7],
  ["wide angle", 5], ["close up", 5], ["bokeh", 6], ["depth of field", 7], ["35mm photograph", 5],
  ["vibrant colors", 8], ["pastel colors", 5], ["muted colors", 4], ["moody", 5], ["dreamy", 5],
  ["elegant", 7], ["smooth", 8], ["illustration", 10], ["anime", 8], ["3d render", 7], ["cel shading", 4],
  ["artstation hd", 4], ["award winning", 6], ["masterpiece", 7], ["ethereal", 5], ["minimalist", 4],
  ["isometric", 4], ["children's book illustration", 4], ["surreal", 6], ["gothic", 4], ["baroque", 3],
];
const totalW = modifiers.reduce((s, [, w]) => s + w, 0);
const pickModifier = () => {
  let r = rand() * totalW;
  for (const [m, w] of modifiers) if ((r -= w) <= 0) return m;
  return modifiers[0][0];
};

const entries: { id: string; prompt: string }[] = [];
for (let i = 0; i < 400; i++) {
  const k = 2 + Math.floor(rand() * 6);
  const mods = new Set<string>();
  while (mods.size < k) mods.add(pickModifier());
  entries.push({ id: `db-${String(i).padStart(4, "0")}`, prompt: [pick(subjects), ...mods].join(", ") });
}

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server", "data", "diffusiondb.json");
writeFileSync(out, JSON.stringify(entries, null, 1));
console.log(`wrote ${entries.length} entries to ${out}`);
