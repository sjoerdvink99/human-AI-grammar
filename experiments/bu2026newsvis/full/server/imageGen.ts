// model_2 (diffusion model) provider. generateImage() is the single swap point:
// set IMAGE_PROVIDER to a real text-to-image backend when one is available.
// Default provider "llm-svg": no diffusion model or API key exists in this environment, so the
// local Claude CLI is asked to paint a styled SVG illustration from the image prompt.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { callLLM } from './llm.ts';

export const ASSET_DIR = path.resolve(import.meta.dirname, 'data/assets');

const ASPECTS: Record<string, [number, number]> = { '16:9': [1280, 720], '4:3': [1024, 768], '1:1': [900, 900] };

export async function generateImage(prompt: string, aspect = '16:9'): Promise<string> {
  const provider = process.env.IMAGE_PROVIDER || 'llm-svg';
  if (provider !== 'llm-svg') throw new Error(`Unknown IMAGE_PROVIDER ${provider}`);
  const [w, h] = ASPECTS[aspect] ?? ASPECTS['16:9'];
  const text = await callLLM(
    `Create a rich, full-bleed illustration as a single SVG document for this image prompt:

"${prompt}"

Requirements: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">; fill the whole canvas with a background;
a clear focal subject that is NOT centred exactly (place it in one third of the frame) so there is calm negative space for a caption;
use gradients, layered shapes and depth; no text, letters, numbers or logos; no external references, scripts or fonts; under 14 KB.
Output only the SVG markup.`,
    { system: 'You are an illustrator who paints with SVG.', timeoutMs: 300_000 },
  );
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Image model returned no SVG');
  const svg = sanitizeSvg(m[0]);
  const name = `img-${crypto.randomBytes(6).toString('hex')}.svg`;
  await fs.mkdir(ASSET_DIR, { recursive: true });
  await fs.writeFile(path.join(ASSET_DIR, name), svg);
  return `/assets-gen/${name}`;
}

/** Removes scripts, event handlers and external references so the image is safe and canvas-drawable. */
export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*"(?!#)[^"]*"/gi, '')
    .replace(/<text[\s\S]*?<\/text>/gi, '');
}
