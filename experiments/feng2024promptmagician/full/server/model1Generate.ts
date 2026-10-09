/**
 * [model_1 generate]~  prompt + sampled_parameters -> generated_image
 * Stand-in for a latent diffusion model: Claude paints an SVG image conditioned
 * on the prompt, guidance scale, and seed. Output is validated and sanitised.
 */
import { callModel } from "./modelProvider";
import type { SampledParameters } from "../shared/types";

const SYSTEM = `You are a text-to-image diffusion model. You render the user's prompt as a single self-contained SVG image.
Output ONLY the SVG markup, beginning with <svg and ending with </svg>. No explanations, no markdown fences.`;

export function guidanceInstruction(g: number) {
  if (g < 4) return "very low: interpret the prompt loosely and creatively; abstract, soft, dreamy; some prompt keywords may be ignored; muted contrast";
  if (g < 7) return "low: follow the main subject but take liberties with style and details; gentle colours";
  if (g < 10) return "balanced: depict the subject and most style keywords faithfully with natural colours";
  if (g < 14) return "high: depict every keyword literally and prominently; strong contrast and saturation";
  return "very high: hyper-literal and over-saturated; exaggerated contrast, harsh edges, keywords repeated or overemphasised (like diffusion over-guidance artefacts)";
}

export function buildModel1Prompt(prompt: string, p: SampledParameters) {
  return `Prompt: ${prompt}

Generation hyper-parameters:
- guidance scale: ${p.guidanceScale} (${guidanceInstruction(p.guidanceScale)})
- random seed: ${p.seed} (use it to decide composition, viewpoint, and palette variation so that different seeds give clearly different images)
- size: ${p.width}x${p.height}

Requirements: viewBox="0 0 ${p.width} ${p.height}", width="${p.width}" height="${p.height}", a full background, layered shapes, gradients and filters as needed to suggest the requested medium and lighting. No text or captions unless the prompt asks for them. No external references, scripts, or images. Keep it under 9000 characters.`;
}

export function sanitizeSvg(raw: string): string {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error("model_1 output contains no <svg> element");
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "");
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 120_000) throw new Error("model_1 output too large");
  return svg;
}

export async function generateImage(prompt: string, params: SampledParameters): Promise<string> {
  const text = await callModel({ role: "model_1", system: SYSTEM, prompt: buildModel1Prompt(prompt, params), timeoutMs: 300_000 });
  return sanitizeSvg(text);
}
