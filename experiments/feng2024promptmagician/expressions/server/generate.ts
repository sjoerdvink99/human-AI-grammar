// model_1 generate~: text-to-image. The local Claude CLI cannot output raster images, so the
// generator draws an SVG. Sampled parameters condition the output.
import { callModel } from './model.js';
import type { SampledParameters } from '../shared/types.js';

const SYSTEM = `You are a text-to-image generator that renders images as SVG.
Output exactly one SVG document and nothing else: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">...</svg>.
Rules: no <script>, no event handlers, no external references (no href to URLs, no <image>, no fonts), no text unless the prompt asks for text. Fill the whole canvas with a background. Use gradients, shapes, paths, and opacity to depict the scene richly. Keep it under 6000 characters.`;

function cfgInstruction(cfg: number) {
  if (cfg < 5) return 'Low guidance: interpret the prompt loosely and creatively; you may drift from it and invent your own composition.';
  if (cfg < 9) return 'Medium guidance: follow the prompt but allow some artistic freedom.';
  if (cfg < 13) return 'High guidance: follow every element of the prompt closely.';
  return 'Very high guidance: follow the prompt literally and intensely; exaggerate its keywords, high contrast and saturation.';
}

function stepsInstruction(steps: number) {
  if (steps < 25) return 'Few sampling steps: keep the image rough and simple, few shapes.';
  if (steps < 60) return 'Normal sampling steps: moderate detail.';
  return 'Many sampling steps: refined, with many layered details.';
}

export function buildGeneratePrompt(prompt: string, p: SampledParameters) {
  return `Prompt: ${prompt}

Parameters:
- guidance scale (cfg) ${p.cfg.toFixed(1)}. ${cfgInstruction(p.cfg)}
- steps ${p.steps}. ${stepsInstruction(p.steps)}
- sampler ${p.sampler}
- seed ${p.seed}: use the seed to choose a distinctive composition, viewpoint, and palette, different from other seeds.

Return only the SVG.`;
}

/** Validates and sanitizes generated SVG; throws if it is not a usable image. */
export function sanitizeSvg(text: string): string {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('generator did not return an SVG');
  let svg = m[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');
  svg = svg.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  svg = svg.replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  if (!/viewBox/i.test(svg)) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 256 256"');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}

export async function generateImage(prompt: string, params: SampledParameters, model?: string): Promise<string> {
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ role: 'model_1', system: SYSTEM, prompt: buildGeneratePrompt(prompt, params), model });
      return sanitizeSvg(text);
    } catch (e) {
      lastErr = e as Error;
    }
  }
  throw lastErr!;
}
