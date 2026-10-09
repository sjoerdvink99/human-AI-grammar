// Model steps of the design. One prompt per operation; each prompt is built only from the
// representations present in the state that precedes the step.
import { z } from 'zod';
import { callModelJson } from './llm.js';
import { checkSvg, sanitizeSvg, SVG_SIZE } from './svg.js';
import { splitKeywords, type WeightedKeyword } from '../src/lib/prompt.js';

// ---------------------------------------------------------------- model_1 modify (process 1)
// r1 (raw idea) -> r2 (refined, comma-separated prompt)
const MODEL_1_SYSTEM = `You are a prompt engineer for a text-to-image generator.
You rewrite a user's rough idea into an effective image prompt.
Rules:
- Output a comma-separated list of 5 to 10 short keywords or phrases.
- The FIRST keyword is the subject (what is depicted), e.g. "a red fox sleeping under a tree".
- The remaining keywords are modifiers: style, medium, lighting, colour palette, composition, mood.
- Keep the user's intent; never add people or text the user did not ask for.
- No weights, no brackets, no quotes, no trailing period.
Reply with JSON only: {"prompt": "<refined prompt>"}`;

export async function refinePrompt(rawPrompt: string): Promise<string> {
  const out = await callModelJson(
    { role: 'model_1', system: MODEL_1_SYSTEM, user: `User idea:\n${rawPrompt}` },
    z.object({ prompt: z.string().min(3).max(600) }),
    (v) => {
      const n = splitKeywords(v.prompt).length;
      return n < 2 || n > 14 ? `prompt must have 2-14 comma-separated keywords, got ${n}` : null;
    },
  );
  return splitKeywords(out.prompt).join(', ');
}

// ---------------------------------------------------------------- model_2 generate (processes 1, 5, 7)
// r2 (+ r33/r34 weights) -> r3 (SVG image) + r4 (seed)
const MODEL_2_GENERATE_SYSTEM = `You are an image generator that draws illustrations as SVG.
You receive a numbered list of prompt keywords. Keyword 0 is the subject; the others are modifiers.
Some keywords carry an emphasis weight (1.0 = normal; >1 = make it more prominent and larger; <1 = make it subtle or small).
Requirements:
- A single <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_SIZE} ${SVG_SIZE}"> document, no width/height attributes.
- Use only shapes, paths, gradients, filters and <g>. No <text>, no <script>, no <image>, no external references.
- EVERY drawn element or group must carry data-k="i,j" listing the indices of the keywords it visually depicts.
  Untagged elements are treated as depicting nothing. Style/lighting/colour keywords that affect the whole picture
  should be tagged on the elements they visibly influence (e.g. a background gradient, light rays, shading groups).
  Child elements inherit the tag of their nearest tagged ancestor unless they set their own.
- Rich, recognisable composition with at least 25 elements; keep the file under 40 KB.
- The variation seed decides composition choices (viewpoint, placement, palette variant); different seeds must give visibly different images.
Reply with JSON only: {"svg": "<svg ...>...</svg>"}`;

export interface GenerateResult {
  svg: string;
  seed: number;
}

export async function generateImage(keys: WeightedKeyword[], seed?: number): Promise<GenerateResult> {
  const s = seed ?? Math.floor(Math.random() * 1_000_000);
  const list = keys.map((k, i) => `${i}: ${k.text}${Math.abs(k.weight - 1) > 1e-6 ? ` (weight ${k.weight.toFixed(1)})` : ''}`).join('\n');
  const out = await callModelJson(
    {
      role: 'model_2',
      system: MODEL_2_GENERATE_SYSTEM,
      user: `Keywords:\n${list}\n\nVariation seed: ${s}`,
      timeoutMs: 300_000,
    },
    z.object({ svg: z.string().min(50) }),
    (v) => {
      try {
        return checkSvg(sanitizeSvg(v.svg), keys.length);
      } catch (e) {
        return (e as Error).message;
      }
    },
  );
  return { svg: sanitizeSvg(out.svg), seed: s };
}

// ---------------------------------------------------------------- model_2 translate (process 3)
// r12 (selected keyword) + r11 (modifiers) -> r13 (vector of r12) + r14* (vectors of modifiers)
// The "embedding" is the generator's reading of each term on fixed, named visual axes, so it can be
// shown and compared by a deterministic tool (tool_1 match).
export const AXES = [
  'realism', 'painterly', 'graphic/flat', 'brightness', 'warmth', 'saturation',
  'contrast/drama', 'detail', 'calm', 'fantasy', 'vintage', 'futuristic',
] as const;

const MODEL_2_TRANSLATE_SYSTEM = `You are the text encoder of an image generator.
For each term you receive, score how strongly it pushes a generated image along each visual axis.
Axes (in this order): ${AXES.join(', ')}.
Scores are numbers from 0 to 1. Terms that do not affect an axis get 0.
Reply with JSON only: {"vectors": {"<term>": [${AXES.map(() => 'n').join(', ')}], ...}} including every term exactly as given.`;

const vectorCache = new Map<string, number[]>();

export async function embedTerms(terms: string[]): Promise<Record<string, number[]>> {
  const unique = [...new Set(terms.map((t) => t.trim()).filter(Boolean))];
  const missing = unique.filter((t) => !vectorCache.has(t.toLowerCase()));
  if (missing.length) {
    const out = await callModelJson(
      { role: 'model_2', system: MODEL_2_TRANSLATE_SYSTEM, user: `Terms:\n${missing.map((t) => `- ${t}`).join('\n')}` },
      z.object({ vectors: z.record(z.string(), z.array(z.number().min(0).max(1)).length(AXES.length)) }),
      (v) => {
        const got = new Set(Object.keys(v.vectors).map((k) => k.toLowerCase()));
        const lost = missing.filter((t) => !got.has(t.toLowerCase()));
        return lost.length ? `missing vectors for: ${lost.join('; ')}` : null;
      },
    );
    for (const [k, vec] of Object.entries(out.vectors)) vectorCache.set(k.toLowerCase(), vec);
  }
  return Object.fromEntries(unique.map((t) => [t, vectorCache.get(t.toLowerCase())!]));
}

// ---------------------------------------------------------------- model_3 modify (process 8)
// r3 + r40 (region) + r41 (instruction) -> r3_2
const MODEL_3_SYSTEM = `You are an SVG image editor performing inpainting.
You receive an SVG illustration, a rectangular region in its ${SVG_SIZE}x${SVG_SIZE} coordinate space, and an edit instruction.
Change ONLY what lies inside the region so that it follows the instruction; everything outside the region must stay identical.
Keep every existing data-k attribute. Tag new elements with data-k listing the keyword indices they depict (from the numbered keyword list), or data-k="" if none.
No <text>, <script>, <image> or external references.
Reply with JSON only: {"svg": "<svg ...>...</svg>"}`;

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export async function editRegion(svg: string, keywords: string[], region: Region, instruction: string): Promise<string> {
  const r = {
    x: Math.round(region.x), y: Math.round(region.y), w: Math.round(region.w), h: Math.round(region.h),
  };
  const out = await callModelJson(
    {
      role: 'model_3',
      system: MODEL_3_SYSTEM,
      user: `Keywords:\n${keywords.map((k, i) => `${i}: ${k}`).join('\n')}\n\nRegion: x=${r.x} y=${r.y} width=${r.w} height=${r.h}\n\nInstruction: ${instruction}\n\nSVG:\n${svg}`,
      timeoutMs: 300_000,
    },
    z.object({ svg: z.string().min(50) }),
    (v) => {
      try {
        return checkSvg(sanitizeSvg(v.svg), keywords.length);
      } catch (e) {
        return (e as Error).message;
      }
    },
  );
  return sanitizeSvg(out.svg);
}
