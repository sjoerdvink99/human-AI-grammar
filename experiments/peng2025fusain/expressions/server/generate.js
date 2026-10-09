// Model operations of the design. One prompt per operation, built only from the
// representations present in the state that precedes it.
import { runModel } from './model.js';

const SIZE = 512;

const OUTPUT_RULES = `
Output format (strict):
- Answer with exactly one SVG document and nothing else: no prose, no markdown fences.
- Root element: <svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">.
- Self-contained: no <script>, no <foreignObject>, no <image>, no external links or fonts, no event attributes.
- Fill the whole ${SIZE}x${SIZE} frame (start with a full-size background shape).
- Aim for a rich, finished, painterly-illustration look: layered shapes, gradients (linearGradient/radialGradient), soft shadows via opacity, filters such as feGaussianBlur or feTurbulence are allowed.
- Keep the file under about 60 KB.`;

/** Process 7: [model generate]~ from image_input + color_control + edge_control + softedge_control. */
export async function generateFromCanvas({ image_input, color_control, edge_control, softedge_control }) {
  requireImages({ image_input, color_control, edge_control, softedge_control });
  const prompt = `You are an image generator conditioned on control images, like a ControlNet-guided diffusion model.
Turn a rough design canvas into a polished, coherent image.

Controls:
- image_input: the user's composed canvas (collaged cut-outs, paint strokes, textures). Keep its subject matter, objects and their placement.
- color_control: a coarse colour layout. Match the colour of each area of your output to it.
- edge_control: hard edges/outlines. Major contours in your output must follow these lines.
- softedge_control: soft boundaries and shading structure. Use it for overall form and lighting.

Interpret what the canvas depicts, then render it as a refined, unified image in the same layout, the same colour scheme, and the same composition. Do not add text or captions.
${OUTPUT_RULES}`;
  return validateSvg(await runModel({ prompt, images: { image_input, color_control, edge_control, softedge_control } }));
}

/** Process 9: [model generate]~ from text_prompt + color_control + edge_control. */
export async function generateFromPrompt({ text_prompt, color_control, edge_control }) {
  requireImages({ color_control, edge_control });
  const text = String(text_prompt || '').trim();
  if (!text) throw httpError(400, 'text_prompt is required');
  if (text.length > 2000) throw httpError(400, 'text_prompt is too long (max 2000 characters)');
  const prompt = `You are a text-to-image generator conditioned on control images, like a ControlNet-guided diffusion model.

Text prompt (what the image should show):
"""${text}"""

Controls:
- color_control: a coarse colour layout. Match the colour of each area of your output to it.
- edge_control: hard edges/outlines. Major contours in your output must follow these lines.

Render the text prompt as a finished image whose structure follows edge_control and whose colours follow color_control. Do not add text or captions unless the prompt asks for them.
${OUTPUT_RULES}`;
  return validateSvg(await runModel({ prompt, images: { color_control, edge_control } }));
}

/** Process 8: [model modify]~ of canvas inside mask. The browser composites the result inside the mask. */
export async function inpaint({ canvas, mask }) {
  requireImages({ canvas, mask });
  const prompt = `You are an inpainting model.

- canvas: the current design.
- mask: white areas are the regions to regenerate; black areas must stay as they are.

Produce a full-frame image in which the white mask regions are filled with new content that blends with the surroundings and completes or improves what the canvas suggests there (refine rough strokes into proper objects, fill gaps plausibly, keep the colour palette and lighting of the canvas). Outside the mask, reproduce the canvas approximately (it will be discarded, only the masked areas are used, so put the effort into the masked areas and their borders).
${OUTPUT_RULES}`;
  return validateSvg(await runModel({ prompt, images: { canvas, mask } }));
}

function requireImages(obj) {
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v !== 'string' || !v.startsWith('data:image/png;base64,')) {
      throw httpError(400, `${k} must be a PNG data URL`);
    }
    if (v.length > 8_000_000) throw httpError(413, `${k} is too large`);
  }
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/**
 * Validates and sanitises generative output. Returns an SVG string sized SIZE x SIZE.
 * Throws when no usable SVG is present.
 */
export function validateSvg(text) {
  const raw = String(text || '');
  const start = raw.search(/<svg[\s>]/i);
  const end = raw.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw httpError(502, 'model did not return an SVG image');
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/<image\b[^>]*>(?:\s*<\/image>)?/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("|')(?!#)[^"']*\2/gi, '');
  if (!/xmlns=["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(svg.slice(0, 400))) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  // Force the rendered size; keep the model's viewBox, or add one.
  svg = svg.replace(/<svg\b([^>]*)>/i, (m, attrs) => {
    let a = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    if (!/viewBox/i.test(a)) a += ` viewBox="0 0 ${SIZE} ${SIZE}"`;
    return `<svg${a} width="${SIZE}" height="${SIZE}">`;
  });
  const shapes = svg.match(/<(rect|circle|ellipse|path|polygon|polyline|line)\b/gi) || [];
  if (shapes.length < 2) throw httpError(502, 'model returned an SVG with almost no content');
  return svg;
}
