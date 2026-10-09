/**
 * model_3 (text-to-image) and model_5 (image captioning).
 *
 * No diffusion model is available offline, so model_3 is realised by asking the language
 * model behind `callModel` to paint an SVG, which is rasterised to PNG. Replace
 * `generateImage` with a diffusion API call to swap in a real text-to-image model.
 */
import { Resvg } from '@resvg/resvg-js';
import path from 'node:path';
import { callModel, ModelError } from './llm.js';
import type { GenerationSettings } from '../../shared/types.js';

export const ASPECTS: Record<GenerationSettings['aspect'], [number, number]> = {
  square: [512, 512],
  landscape: [640, 448],
  portrait: [448, 640],
};

const VARIATION_TEXT: Record<GenerationSettings['variation'], string> = {
  low: 'Stay close to a conventional, faithful depiction.',
  medium: 'Choose your own composition, camera angle and palette.',
  high: 'Be bold and unexpected in composition, viewpoint and palette while still depicting the prompt.',
};

const IMAGE_SYSTEM =
  'You are a text-to-image renderer. You turn image prompts into a single self-contained SVG image. ' +
  'Interpret subject AND every style modifier (medium, artist style, lighting, colour, mood, detail) visually. ' +
  'Use rich shapes, gradients, filters and layering; no text or captions in the image; no external references, images or fonts. ' +
  'Output only the SVG markup, starting with <svg and ending with </svg>.';

export async function generateImage(
  prompt: string,
  negativePrompt: string,
  settings: GenerationSettings,
  seed: number,
): Promise<{ svg: string; png: Buffer }> {
  const [w, h] = ASPECTS[settings.aspect];
  const ask =
    `Image prompt: ${prompt}\n` +
    (negativePrompt.trim() ? `Negative prompt (must NOT appear in the image): ${negativePrompt}\n` : '') +
    `Canvas: width="${w}" height="${h}" viewBox="0 0 ${w} ${h}".\n` +
    `Seed ${seed}: ${VARIATION_TEXT[settings.variation]} This seed's image must differ from other seeds.\n`;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ prompt: ask, system: IMAGE_SYSTEM, model: process.env.CLAUDE_IMAGE_MODEL });
      const m = text.match(/<svg[\s\S]*<\/svg>/i);
      if (!m) throw new ModelError('No SVG in model output');
      let svg = m[0];
      if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
      const png = Buffer.from(
        new Resvg(svg, { fitTo: { mode: 'width', value: w }, background: 'white' }).render().asPng(),
      );
      return { svg, png };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new ModelError(String(lastErr));
}

const CAPTION_SYSTEM =
  'You are an image captioning model. Look at the image you are given and write one plain caption ' +
  '(one sentence, at most 25 words) describing what is visible: subject, setting, medium/style, colours. ' +
  'Output only the caption.';

/** model_5 generate: caption a PNG on disk (the model reads the file with its Read tool). */
export async function captionImage(pngPath: string): Promise<string> {
  const abs = path.resolve(pngPath);
  const text = await callModel({
    prompt: `Read the image file at ${abs} and caption it.`,
    system: CAPTION_SYSTEM,
    tools: ['Read'],
    addDirs: [path.dirname(abs)],
    model: process.env.CLAUDE_CAPTION_MODEL,
  });
  const caption = text.trim().split('\n').filter(Boolean).pop() ?? '';
  if (!caption) throw new ModelError('Empty caption');
  return caption.replace(/^caption:\s*/i, '').slice(0, 300);
}
