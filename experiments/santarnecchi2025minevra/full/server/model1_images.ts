// model_1 generate~ — text-to-image. augmented_prompt_1 → images_1 (one candidate per call).
// Substitution: the "diffusion model" is Claude producing an SVG illustration.
import { callModel } from './model.ts';
import { sanitizeSvg } from './svg.ts';
import type { CandidateImage } from '../shared/types.ts';

const VARIATIONS = [
  'a faithful, typical version of the object',
  'a variation with a different silhouette and proportions',
  'a variation with a different colour palette and materials',
  'a more stylised, characterful variation',
];

const SYSTEM = `You are an image generator that renders objects as SVG illustrations.
Output a single, self-contained SVG (viewBox="0 0 512 512", no external references, no scripts, no text elements).
Structure it in exactly two top-level groups:
  <g id="background"> ... a simple backdrop that fills the canvas (floor, wall, sky, gradient) ... </g>
  <g id="object"> ... the requested object only ... </g>
The object must be whole, centered, occupy roughly 60-80% of the canvas, drawn in a three-quarter front view
with shading (gradients welcome) so its 3D form, parts and colours are readable.`;

export async function generateImage(augmentedPrompt: string, variant: number): Promise<CandidateImage> {
  const out = (await callModel({
    role: 'model_1',
    system: SYSTEM,
    prompt: `Request: ${augmentedPrompt}\nVariation ${variant + 1} of 4: ${VARIATIONS[variant % VARIATIONS.length]}.`,
    jsonSchema: {
      type: 'object',
      properties: { svg: { type: 'string', description: 'Complete <svg>…</svg> markup' } },
      required: ['svg'],
    },
  })) as { svg?: unknown };
  if (typeof out.svg !== 'string') throw new Error('model_1 returned no svg');
  const svg = sanitizeSvg(out.svg);
  return { id: `img_${Date.now().toString(36)}_${variant}`, svg };
}
