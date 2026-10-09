// Model steps. One prompt per operation, built only from the representations in the preceding state.
import { callModel, parseJsonObject } from "./model";
import { extractSvg, sanitizeSvg, compositeInpaint, maskBounds } from "./svg";
import { tokenize } from "../shared/prompt";
import { parseCrossAttention, scaleCrossAttention, type CrossAttention } from "../shared/crossAttention";
import type { MaskDab } from "../shared/types";

// ---------------------------------------------------------------- model_1 modify~ (process 1)

const MODEL1_SYSTEM = `You are a prompt optimization model for a text-to-image diffusion model, trained to turn plain
descriptions into prompts that produce aesthetically pleasing images. Rewrite the user's description:
- keep every piece of content the user asked for (subject, objects, colours, actions, setting);
- reorganize it into a concise subject phrase first, followed by comma-separated phrases;
- append 4 to 7 image style modifiers commonly used by the text-to-image community (art medium, artist style,
  lighting, rendering engine, quality terms such as "highly detailed", "trending on artstation");
- no sentences, no quotes, no negative prompts, at most 60 words.
Respond with JSON only: {"prompt": "<optimized prompt>"}`;

export async function model1OptimizePrompt(initialPrompt: string): Promise<string> {
  const text = await callModel({ role: "model_1 modify", system: MODEL1_SYSTEM, prompt: `Description: ${initialPrompt}` });
  const { prompt } = parseJsonObject<{ prompt?: unknown }>(text);
  if (typeof prompt !== "string" || !prompt.trim()) throw new Error("model_1 returned no prompt");
  const clean = prompt.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length > 600) throw new Error("model_1 returned an over-long prompt");
  return clean;
}

// ---------------------------------------------------------------- model_2 generate~ (processes 1, 5, 7)

const MODEL2_SYSTEM = `You are an image generator standing in for a text-to-image diffusion model. You draw the image
described by a prompt as a single self-contained SVG on a 512x512 canvas (viewBox="0 0 512 512").
Draw a complete, rich picture: a full background, the subject, secondary objects, shading and texture. Follow the
style modifiers visibly (e.g. "watercolor" -> soft translucent washes; "pixel art" -> square pixels; "cinematic
lighting" -> strong directional light and shadows; artist names -> evoke that artist's palette and composition).

Cross-attention annotation (required): the prompt is given as numbered tokens. Every drawn element (or the <g>
group that contains it) MUST carry data-attn="i:w j:w ..." listing the token indices that caused that element and
how strongly (w between 0.05 and 1). Content tokens (objects, colours) attend to the elements that depict them;
style tokens (medium, lighting, artist, quality) attend broadly to the elements they affect, including the
background. Function words may be left out. Use only token indices that exist.

When a token has an attention factor, scale its visual influence accordingly: factor > 1 makes that concept more
prominent, larger, more saturated or more frequent; factor < 1 weakens it; factor 0 removes it.
Use only SVG shapes, paths, text-free drawing, gradients, patterns and filters. No <script>, no <image>, no external
references, no text elements. Output only the SVG markup, nothing else.`;

export interface Model2Output {
  svg: string;
  tokens: string[];
  crossAttention: CrossAttention;
}

export async function model2Generate(prompt: string, factors: Record<number, number> = {}): Promise<Model2Output> {
  const tokens = tokenize(prompt).map((t) => t.text);
  if (!tokens.length) throw new Error("prompt is empty");
  const tokenList = tokens.map((t, i) => `${i}: ${t}`).join("\n");
  const factorLines = Object.entries(factors)
    .filter(([i]) => Number(i) < tokens.length)
    .map(([i, f]) => `token ${i} (${tokens[Number(i)]}): attention factor ${f}`);
  const userPrompt =
    `Prompt: ${prompt}\n\nTokens:\n${tokenList}` +
    (factorLines.length ? `\n\nAttention factors:\n${factorLines.join("\n")}` : "");

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ role: "model_2 generate", system: MODEL2_SYSTEM, prompt: userPrompt });
      let svg = sanitizeSvg(extractSvg(text));
      // runtime hook: scale the selected tokens' cross-attention outputs (process 7)
      svg = scaleCrossAttention(svg, tokens.length, factors);
      const crossAttention = parseCrossAttention(svg, tokens);
      if (!crossAttention.elements.some((e) => Object.keys(e.weights).length)) {
        throw new Error("model_2 output had no cross-attention annotations");
      }
      return { svg, tokens, crossAttention };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------- model_2 translate (process 3)

export const STYLE_AXES = [
  "photographic realism", "painterly brushwork", "line art / drawing", "3D rendered / CGI", "flat graphic / cartoon",
  "fantasy / mythical", "science fiction / futuristic", "dark / gloomy mood", "bright / cheerful mood",
  "warm colour palette", "saturated / vibrant colour", "fine detail / sharpness", "dramatic lighting",
  "classical / historical art", "anime / East Asian illustration", "technical quality / resolution term",
];

const MODEL2_EMBED_SYSTEM = `You are the text encoder of a text-to-image model. For each image style modifier you
are given, output an embedding: a vector of ${STYLE_AXES.length} numbers between 0 and 1, one per axis, in this order:
${STYLE_AXES.map((a, i) => `${i}. ${a}`).join("\n")}
Rate how strongly adding the modifier to a prompt pushes the generated image along each axis.
Respond with JSON only: {"embeddings": {"<modifier exactly as given>": [numbers...]}}`;

export async function model2EmbedBatch(modifiers: string[]): Promise<Record<string, number[]>> {
  const text = await callModel({
    role: "model_2 translate",
    system: MODEL2_EMBED_SYSTEM,
    prompt: `Modifiers:\n${modifiers.map((m) => `- ${m}`).join("\n")}`,
  });
  const { embeddings } = parseJsonObject<{ embeddings?: Record<string, unknown> }>(text);
  const out: Record<string, number[]> = {};
  const wanted = new Map(modifiers.map((m) => [m.toLowerCase(), m]));
  for (const [k, v] of Object.entries(embeddings ?? {})) {
    const key = wanted.get(k.toLowerCase());
    if (!key || !Array.isArray(v) || v.length !== STYLE_AXES.length) continue;
    const vec = v.map((x) => Math.min(1, Math.max(0, Number(x) || 0)));
    out[key] = vec;
  }
  return out;
}

// ---------------------------------------------------------------- model_3 modify~ (process 8)

const MODEL3_SYSTEM = `You are an image inpainting model working on SVG images (512x512, viewBox 0 0 512 512).
You receive the current image, a masked region, and optionally an inpainting prompt. Produce NEW content that
fills the masked region only: if a prompt is given, depict it inside the region; if no prompt is given, remove
whatever is in the region and continue the surrounding background seamlessly. Match the colours, lighting and style of
the surrounding image. Your output will be clipped to the mask, so first cover the whole bounding box with
background that matches its surroundings, then draw the new content on top.
Output only an SVG <g>...</g> fragment (no <svg> root, no <script>, no <image>, no text).`;

export async function model3Inpaint(svg: string, mask: MaskDab[], inpaintingPrompt: string): Promise<string> {
  if (!mask.length) throw new Error("inpainting mask is empty");
  const b = maskBounds(mask);
  const dabs = mask.length > 60 ? mask.filter((_, i) => i % Math.ceil(mask.length / 60) === 0) : mask;
  const prompt =
    `Current image:\n${svg}\n\nMasked region bounding box: x=${b.x} y=${b.y} width=${b.w} height=${b.h}\n` +
    `Mask brush dabs (cx cy r): ${dabs.map((d) => `${Math.round(d.x)} ${Math.round(d.y)} ${Math.round(d.r)}`).join("; ")}\n\n` +
    (inpaintingPrompt.trim() ? `Inpainting prompt: ${inpaintingPrompt.trim()}` : "No inpainting prompt: remove the masked content.");
  const text = await callModel({ role: "model_3 modify", system: MODEL3_SYSTEM, prompt });
  const start = text.search(/<(g|svg)[\s>]/i);
  if (start < 0) throw new Error("model_3 returned no SVG fragment");
  const end = Math.max(text.lastIndexOf("</g>") + 4, text.lastIndexOf("</svg>") + 6);
  const fragment = text.slice(start, end > start ? end : undefined);
  return compositeInpaint(svg, fragment, mask, `inpaint-${Date.now().toString(36)}`);
}
