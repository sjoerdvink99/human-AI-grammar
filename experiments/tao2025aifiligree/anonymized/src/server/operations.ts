// One function per model operation in the design. Each prompt is built only from the
// representations in the state that precedes the step.
import { randomUUID } from 'node:crypto';
import { callModel } from './model.js';
import { checkSvg } from './svg.js';
import {
  ASPECT_SIZE,
  type GenerationSettings,
  type ImageArtifact,
  type Region,
} from '../shared/types.js';

const SVG_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'short title (max 6 words)' },
    svg: { type: 'string', description: 'complete standalone SVG document' },
  },
  required: ['title', 'svg'],
} as const;

const SVG_RULES = `Rules for the SVG you output:
- A single standalone <svg> element with xmlns="http://www.w3.org/2000/svg".
- Use only shapes, paths, text, groups, gradients, patterns, clipPaths, masks and filters.
- Do NOT use <script>, <style>, <image>, <use>, <foreignObject>, event handlers, or any external URL.
- Fill the entire canvas, starting with a full-size background.
- Keep it under ~60 KB.`;

type Raw = { title: string; svg: string };

/** Calls the model, validates the SVG, retries once with the validation error as feedback. */
async function generateValidated(
  role: Parameters<typeof callModel>[0]['role'],
  system: string,
  prompt: string,
  width: number,
  height: number,
): Promise<ImageArtifact> {
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was rejected: ${lastErr}. Fix this.`;
    const out = await callModel<Raw>({ role, system, prompt: p, schema: SVG_SCHEMA });
    try {
      const checked = checkSvg(out.svg, width, height);
      return { id: randomUUID(), title: (out.title || 'Untitled').slice(0, 80), ...checked };
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  throw new Error(`model output failed validation: ${lastErr}`);
}

// ---- Process 1: (r1 + r2) -> [model generate]~ -> (r3)* -------------------------------------

const GENERATE_SYSTEM = `You are an illustrator who draws images as SVG code. ${SVG_RULES}`;

export function buildGeneratePrompt(prompt: string, s: GenerationSettings, variant: number): string {
  const [w, h] = ASPECT_SIZE[s.aspectRatio];
  return [
    `Draw this image: ${prompt}`,
    `Style: ${s.style}.`,
    `Color palette: ${s.palette === 'any' ? 'your choice' : s.palette}.`,
    `Canvas: ${w}x${h} (viewBox="0 0 ${w} ${h}").`,
    `This is candidate #${variant + 1} of ${s.count}; make a distinct interpretation (composition, viewpoint, details) from the other candidates.`,
  ].join('\n');
}

export async function generateCandidates(prompt: string, settings: GenerationSettings) {
  const [w, h] = ASPECT_SIZE[settings.aspectRatio];
  const results = await Promise.allSettled(
    Array.from({ length: settings.count }, (_, i) =>
      generateValidated('generate-candidate', GENERATE_SYSTEM, buildGeneratePrompt(prompt, settings, i), w, h),
    ),
  );
  const candidates: ImageArtifact[] = [];
  const errors: string[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') candidates.push(r.value);
    else errors.push((r.reason as Error).message);
  }
  return { candidates, errors };
}

// ---- Process 2: (r5 + r6 + r7) -> [model generate]~ -> (r8) ----------------------------------

const REFERENCE_SYSTEM = `You are an illustrator who creates new SVG images guided by a reference SVG. ${SVG_RULES}`;

export function strengthGuidance(strength: number): string {
  if (strength < 0.25) return 'Stay very close to the reference: keep its composition, shapes, colors and style; only make the changes the prompt requires.';
  if (strength < 0.5) return 'Keep the reference composition and style recognisable, but adapt content freely where the prompt asks.';
  if (strength < 0.75) return 'Use the reference loosely: borrow its palette and general layout, but redraw the content for the prompt.';
  return 'Treat the reference only as inspiration (mood, palette); the prompt dominates and the composition may change completely.';
}

export function buildReferencePrompt(reference: ImageArtifact, prompt: string, strength: number): string {
  return [
    `Reference image (SVG, ${reference.width}x${reference.height}):`,
    reference.svg,
    '',
    `Create a new image: ${prompt}`,
    `Transformation strength: ${strength.toFixed(2)} on a 0–1 scale (0 = identical to reference, 1 = ignore reference).`,
    strengthGuidance(strength),
    `Canvas: ${reference.width}x${reference.height} (viewBox="0 0 ${reference.width} ${reference.height}").`,
  ].join('\n');
}

export function generateFromReference(reference: ImageArtifact, prompt: string, strength: number) {
  return generateValidated(
    'generate-from-reference',
    REFERENCE_SYSTEM,
    buildReferencePrompt(reference, prompt, strength),
    reference.width,
    reference.height,
  );
}

// ---- Process 3: (r8 + r9 + r10) -> [model modify]~ -> (r8) ------------------------------------

const MODIFY_SYSTEM = `You are an illustrator who edits SVG images locally ("inpainting"). You receive an SVG,
a rectangular region and an instruction. Return the full edited SVG. Change only what lies inside the region;
everything outside it must stay as it was. ${SVG_RULES}`;

export function buildModifyPrompt(image: ImageArtifact, region: Region, instruction: string): string {
  const r = (n: number) => Math.round(n);
  return [
    `Current image (SVG, ${image.width}x${image.height}):`,
    image.svg,
    '',
    `Region to edit: x=${r(region.x)}, y=${r(region.y)}, width=${r(region.width)}, height=${r(region.height)} (viewBox coordinates).`,
    `Instruction for this region: ${instruction}`,
    'The new content must blend with the surroundings at the region border.',
  ].join('\n');
}

/** Prefix all ids inside an SVG fragment so nested versions cannot clash. */
export function prefixIds(svg: string, prefix: string): string {
  return svg
    .replace(/\sid\s*=\s*"([^"]+)"/g, ` id="${prefix}$1"`)
    .replace(/url\(\s*#([^)\s]+)\s*\)/g, `url(#${prefix}$1)`)
    .replace(/(xlink:href|href)\s*=\s*"#([^"]+)"/g, `$1="#${prefix}$2"`);
}

/**
 * Enforces the spatial selection: the edited image is shown only inside r9; outside it the
 * previous version is kept exactly. Done in code, not only asked of the model.
 */
export function compositeRegion(previous: ImageArtifact, edited: string, region: Region): string {
  const { width: w, height: h } = previous;
  const tag = randomUUID().slice(0, 8);
  const inner = (svg: string, p: string) =>
    prefixIds(svg, p).replace(/<svg\b/, '<svg x="0" y="0"');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs><clipPath id="r${tag}"><rect x="${region.x}" y="${region.y}" width="${region.width}" height="${region.height}"/></clipPath></defs>` +
    inner(previous.svg, `p${tag}-`) +
    `<g clip-path="url(#r${tag})">${inner(edited, `e${tag}-`)}</g></svg>`;
}

export async function modifyRegion(image: ImageArtifact, region: Region, instruction: string): Promise<ImageArtifact> {
  const edited = await generateValidated(
    'modify-region',
    MODIFY_SYSTEM,
    buildModifyPrompt(image, region, instruction),
    image.width,
    image.height,
  );
  const svg = checkSvg(compositeRegion(image, edited.svg, region), image.width, image.height).svg;
  return { ...edited, id: randomUUID(), svg };
}
