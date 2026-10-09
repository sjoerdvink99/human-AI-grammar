/**
 * One prompt per model operation in the design. Each prompt is built only
 * from the representations in the state that precedes the model step.
 */
import { callModel, type ModelImage } from "./model.js";
import { extractSvg, innerSvg, sanitizeSvg } from "./svg.js";

export const CANVAS = { w: 512, h: 512 };

const SYSTEM = `You are an illustrator that paints with SVG. You turn rough collages and control maps into finished, coherent illustrations.
Rules for every answer:
- Reply with exactly one SVG document and nothing else: no prose, no markdown fences.
- Self-contained: no <image>, no external URLs, no scripts, no fonts other than generic families.
- Use gradients, layered paths, soft shadows (via semi-transparent shapes or feGaussianBlur filters) to look polished.
- Keep it under about 60 KB.`;

async function svgFromModel(prompt: string, images: ModelImage[], viewBox = CANVAS) {
  const res = await callModel({ system: SYSTEM, prompt, images });
  const svg = sanitizeSvg(extractSvg(res.text), viewBox);
  return { svg, costUsd: res.costUsd, durationMs: res.durationMs };
}

/** P7: (r3_1 + r12_1 + r13_1 + r14_1 + r15_1) -> [model generate]~ -> r16_1 */
export function generateFromMaps(input: {
  r3: string;
  r12: string;
  r13: string;
  r14: string;
  r15: string;
}) {
  const prompt = `Render the collage canvas as a finished illustration.
You are given the canvas itself and four control maps that were decomposed from it:
- r3_canvas: the rough collage (cut-outs, brush strokes, textures) as the user composed it.
- r12_edges: edge map. Follow its main contours and object outlines.
- r13_colors: colour layout. Match where each colour family sits.
- r14_composition: composition map. Each flat region is one object or element; keep their positions, sizes and stacking.
- r15_values: value map. Respect light and dark areas.
Infer what the objects are from the canvas and create a unified, stylistically consistent picture that keeps the layout.
Output an SVG with viewBox="0 0 ${CANVAS.w} ${CANVAS.h}".`;
  return svgFromModel(prompt, [
    { name: "r3_canvas", dataUrl: input.r3 },
    { name: "r12_edges", dataUrl: input.r12 },
    { name: "r13_colors", dataUrl: input.r13 },
    { name: "r14_composition", dataUrl: input.r14 },
    { name: "r15_values", dataUrl: input.r15 },
  ]);
}

/** P9: (r3_1 + r11_1 + r13_2 + r14_2) -> [model generate]~ -> r16_3 */
export function generateFromPrompt(input: { r3: string; r11: string; r13: string; r14: string }) {
  const prompt = `Render a finished illustration guided by the user's text prompt and the layout of their collage canvas.
User prompt (r11): """${input.r11.slice(0, 2000)}"""
You are given:
- r3_canvas: the rough collage.
- r13_colors: colour layout decomposed from it. Use it as the palette and colour placement.
- r14_composition: composition map. Each flat region is one element; keep positions and sizes.
The prompt decides what is depicted and the style; the maps decide where things go and their colours.
Output an SVG with viewBox="0 0 ${CANVAS.w} ${CANVAS.h}".`;
  return svgFromModel(prompt, [
    { name: "r3_canvas", dataUrl: input.r3 },
    { name: "r13_colors", dataUrl: input.r13 },
    { name: "r14_composition", dataUrl: input.r14 },
  ]);
}

export interface MaskRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** P8: (r3_1 + r18_1) -> [model modify]~ -> r16_2 */
export async function modifyRegion(input: { r3: string; r18: { rect: MaskRect; mask: string } }) {
  const { rect } = input.r18;
  const W = Math.max(1, Math.round(rect.w));
  const H = Math.max(1, Math.round(rect.h));
  const prompt = `Re-render one region of the collage canvas as finished artwork; the rest of the canvas stays as it is.
You are given:
- r3_canvas: the full ${CANVAS.w}x${CANVAS.h} collage.
- r18_mask: the mask (white = region to re-render). The region is the rectangle x=${Math.round(rect.x)}, y=${Math.round(rect.y)}, width=${W}, height=${H} in canvas pixels.
Paint a polished replacement for what is inside that rectangle: keep the same objects, colours and layout, but make it look finished, and blend the edges into the surrounding canvas.
Output an SVG for the rectangle only, with viewBox="0 0 ${W} ${H}" (coordinates relative to the rectangle's top-left corner).`;
  const patch = await svgFromModel(
    prompt,
    [
      { name: "r3_canvas", dataUrl: input.r3 },
      { name: "r18_mask", dataUrl: input.r18.mask },
    ],
    { w: W, h: H },
  );
  // tool-side compositing: canvas + patch clipped to the mask rectangle
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${CANVAS.w}" height="${CANVAS.h}" viewBox="0 0 ${CANVAS.w} ${CANVAS.h}">
<image href="${input.r3}" x="0" y="0" width="${CANVAS.w}" height="${CANVAS.h}"/>
<svg x="${Math.round(rect.x)}" y="${Math.round(rect.y)}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" overflow="hidden">${innerSvg(patch.svg)}</svg>
</svg>`;
  return { svg, patch: patch.svg, costUsd: patch.costUsd, durationMs: patch.durationMs };
}
