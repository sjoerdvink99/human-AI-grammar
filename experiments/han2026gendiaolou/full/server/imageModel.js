// model_2 provider: image-to-image generation (diaolou_rendering + synthesis_request → image).
//
// No image-generation API is available in this environment, so the default provider asks the
// language model (through callModel) for vector layers — background, foreground overlays and a
// re-colouring palette — and composites them in code around the unchanged base rendering, then
// applies a deterministic style filter. To use a real img2img model (e.g. a ComfyUI server that
// runs the node workflow in synthesis_request), replace modifyImage() and keep its signature.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './llm.js';
import { sanitizeSvgFragment, safeColor } from './validate.js';

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
const TOKENS = { wall: '#d9cfbf', shade: '#b5a993', crown: '#ece4d4' };

export function loadBaseRendering() {
  const svg = fs.readFileSync(path.join(ASSETS, 'diaolou-base.svg'), 'utf8');
  const tower = svg.split('<!--TOWER-START-->')[1].split('<!--TOWER-END-->')[0];
  const landscape = svg.slice(svg.indexOf('>') + 1, svg.indexOf('<!--TOWER-START-->'));
  return { svg, tower, landscape };
}

const VARIANT_HINTS = [
  'Emphasise atmosphere: sky, light and weather.',
  'Emphasise people and activity in the foreground.',
  'Emphasise the condition and details of the tower itself (overlays on its walls and crown).',
  'Emphasise the surrounding landscape and village.',
];

const STYLE_FILTERS = {
  'watercolour': '<filter id="style" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="3" seed="SEED" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="0.8"/></filter>',
  'ink wash': '<filter id="style" x="0" y="0" width="100%" height="100%"><feColorMatrix type="saturate" values="0.08" result="g"/><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="SEED" result="n"/><feDisplacementMap in="g" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter>',
  'archival photograph': '<filter id="style" x="0" y="0" width="100%" height="100%"><feColorMatrix type="matrix" values="0.39 0.77 0.19 0 0 0.35 0.69 0.17 0 0 0.27 0.53 0.13 0 0 0 0 0 1 0" result="s"/><feGaussianBlur in="s" stdDeviation="0.6"/></filter>',
  'painterly realism': '<filter id="style" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="SEED" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G"/></filter>',
};

const IMAGE_SYSTEM = `You are an image-to-image renderer working in SVG. You receive a base rendering of a Kaiping Diaolou and a generation request, and you return vector layers that transform the scene.
Canvas: 800x600, origin top-left. Ground line at y=470. The tower occupies x 318–482, y 60–470 and is kept by the compositor; you can recolour it and draw overlays on top of it (cracks, vines, stains, scaffolding, lanterns, flood water...).
Use only SVG shape elements (g, path, rect, circle, ellipse, line, polyline, polygon, linearGradient, radialGradient, stop, defs). No text, no images, no scripts, no external references. Gradients must have ids prefixed with "v".
Draw people as simple silhouettes. Aim for 25–60 elements per layer; keep it readable.`;

/**
 * model_2 modify~: one image from the synthesis request and the base rendering.
 * @returns {Promise<{svg:string,title:string,seed:number}>}
 */
export async function modifyImage(synthesisRequest, variant) {
  const base = loadBaseRendering();
  const seed = synthesisRequest.seeds[variant];
  const sampler = synthesisRequest.nodes.find(n => n.type === 'Img2ImgSampler');
  const style = synthesisRequest.nodes.find(n => n.type === 'StylePreset').inputs;
  const out = await callModel({
    system: IMAGE_SYSTEM,
    prompt: `Generation request (variant ${variant + 1} of 4, seed ${seed}, denoise ${sampler.inputs.denoise}):
Positive prompt: ${synthesisRequest.prompt}
Negative prompt: ${synthesisRequest.negativePrompt}
Style preset: ${style.style}; time of day: ${style.timeOfDay}; weather: ${style.weather}.
${VARIANT_HINTS[variant % 4]}

Base rendering default background (for reference; you replace it):
${base.landscape.slice(0, 1800)}

Return:
- background: SVG fragment drawn behind the tower (must cover the full 800x600 canvas: sky, hills, ground, village)
- foreground: SVG fragment drawn over the tower and scene
- palette: hex colours for the tower's wall, shade and crown
- title: a short title for the image (max 8 words)`,
    schema: {
      type: 'object',
      properties: {
        background: { type: 'string' },
        foreground: { type: 'string' },
        palette: { type: 'object', properties: { wall: { type: 'string' }, shade: { type: 'string' }, crown: { type: 'string' } }, required: ['wall', 'shade', 'crown'] },
        title: { type: 'string' },
      },
      required: ['background', 'foreground', 'palette', 'title'],
    },
  });
  return { svg: composeImage(base, out, style.style, seed), title: String(out.title || 'Untitled').slice(0, 80), seed };
}

/** Composite the layers around the preserved tower (deterministic). */
export function composeImage(base, layers, style, seed) {
  const background = sanitizeSvgFragment(layers.background) || base.landscape;
  const foreground = sanitizeSvgFragment(layers.foreground);
  const p = layers.palette || {};
  const tower = base.tower
    .replaceAll(TOKENS.wall, safeColor(p.wall, TOKENS.wall))
    .replaceAll(TOKENS.shade, safeColor(p.shade, TOKENS.shade))
    .replaceAll(TOKENS.crown, safeColor(p.crown, TOKENS.crown));
  const filter = (STYLE_FILTERS[style] || STYLE_FILTERS['painterly realism']).replaceAll('SEED', String(seed % 1000));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600"><defs>${filter}</defs>` +
    `<rect width="800" height="600" fill="#e8e2d4"/><g filter="url(#style)">${background}${tower}${foreground}</g></svg>`;
}
