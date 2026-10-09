// One prompt per model operation in the design. Each prompt is built only from the representations
// in the state that precedes the step. The model stands in for a diffusion model and paints in SVG.
import type { Mask, ModelRequestBody, Rect } from '../src/types.js';
import { TILE_SIZE, WORLD_H, WORLD_W } from '../src/types.js';

export interface BuiltPrompt { system: string; prompt: string; output: 'image' | 'fragment'; width: number; height: number; role: string }

const STYLE = `Style: a rich, painterly flat-vector illustration suitable for a fantasy/fiction world map tile.
Use layered shapes, gradients, soft shadows and atmospheric depth. No text or lettering unless explicitly requested.
Allowed elements: svg, g, defs, path, rect, circle, ellipse, polygon, polyline, line, linearGradient, radialGradient, stop,
clipPath, mask, filter, feGaussianBlur, feOffset, feBlend, feFlood, feComposite, feMerge, feMergeNode, use.
No <text>, <image>, <script>, <foreignObject>, external URLs or CSS imports. Keep the markup under about 14 KB.`;

const SYSTEM_IMAGE = `You are the image-generation model of a world-building tool, standing in for a diffusion model.
You "paint" by writing SVG. Reply with exactly one complete <svg>…</svg> document and nothing else — no prose, no code fences.
${STYLE}`;

const SYSTEM_FRAGMENT = `You are the inpainting model of a world-building tool, standing in for a diffusion model.
You "paint" by writing SVG elements that will be layered over an existing image and clipped to a mask.
Reply with exactly one <g>…</g> element and nothing else — no prose, no code fences, no <svg> root.
${STYLE}`;

const VARIATIONS = [
  'Follow the description faithfully with a balanced composition.',
  'Choose a different viewpoint or framing than the obvious one, and a contrasting lighting/time of day.',
  'Take a bolder, more stylised interpretation with an unexpected but fitting colour palette.',
  'Emphasise atmosphere: weather, haze, depth layers.',
  'Emphasise fine detail and texture in the foreground.',
];

function variation(v: number, of: number): string {
  return `This is candidate ${v + 1} of ${of}; make it clearly distinct from the others. ${VARIATIONS[v % VARIATIONS.length]}`;
}

function clip(svg: string, max = 30000): string {
  return svg.length <= max ? svg : svg.slice(0, max) + '\n<!-- [truncated] -->';
}

function rectList(rects: Rect[], max = 40): string {
  const shown = rects.slice(0, max).map((r) => `(x=${r.x}, y=${r.y}, w=${r.w}, h=${r.h})`).join(' ');
  return rects.length > max ? `${shown} … and ${rects.length - max} more` : shown;
}

export function bbox(mask: Mask): Rect | null {
  if (!mask.rects.length) return null;
  const x0 = Math.min(...mask.rects.map((r) => r.x));
  const y0 = Math.min(...mask.rects.map((r) => r.y));
  const x1 = Math.max(...mask.rects.map((r) => r.x + r.w));
  const y1 = Math.max(...mask.rects.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function maskText(mask: Mask): string {
  const b = bbox(mask);
  return b ? `bounding box (x=${b.x}, y=${b.y}, w=${b.w}, h=${b.h}); exact area = union of rectangles ${rectList(mask.rects)}` : '(empty)';
}

export function buildPrompt(body: ModelRequestBody): BuiltPrompt {
  const v = variation(body.variation, body.of);
  const S = TILE_SIZE;
  switch (body.op) {
    // P1 [model generate]~  scene_prompt → tile_candidates
    case 'generate-tile':
      return {
        role: 'generate-tile', system: SYSTEM_IMAGE, output: 'image', width: S, height: S,
        prompt: `Paint a ${S}×${S} full-bleed scene tile (viewBox 0 0 ${S} ${S}) for this scene description:\n"""${body.scenePrompt}"""\n${v}`,
      };
    // P2 [model generate]~  sketch_prompt + sketch → sketch_candidates
    case 'generate-from-sketch':
      return {
        role: 'generate-from-sketch', system: SYSTEM_IMAGE, output: 'image', width: S, height: S,
        prompt: `The user drew a rough sketch of a scene on a ${S}×${S} canvas and described it.
Description: """${body.sketchPrompt}"""
Rough sketch (stroke colours hint at intended colours; positions show the intended composition):
${clip(body.sketchSvg, 20000)}
Paint a higher-fidelity ${S}×${S} full-bleed scene (viewBox 0 0 ${S} ${S}) that keeps the sketch's composition — put the major shapes where the strokes are — and realises the description. Do not draw the sketch strokes literally.
${v}`,
      };
    // P3 [model modify]~  tile_image + scene_prompt + sketch → sketch_candidates
    case 'modify-with-sketch':
      return {
        role: 'modify-with-sketch', system: SYSTEM_IMAGE, output: 'image', width: S, height: S,
        prompt: `Revise an existing ${S}×${S} scene tile. The user drew additional details over it.
Scene description (unchanged): """${body.scenePrompt}"""
Current image:
${clip(body.tileSvg)}
Strokes the user drew on top (same coordinate system; they indicate new or changed details at those positions):
${clip(body.sketchSvg, 15000)}
Return the revised full image: keep everything the strokes do not touch as close to the current image as possible (reuse its markup), and turn the strokes into properly rendered details that fit the scene. Do not draw the raw strokes.
${v}`,
      };
    // P4 [model modify]~  tile_image + scene_prompt + region_descriptions + region_masks → region_candidates
    case 'modify-regions':
      return {
        role: 'modify-regions', system: SYSTEM_FRAGMENT, output: 'fragment', width: S, height: S,
        prompt: `Inpaint new content into masked regions of an existing ${S}×${S} scene tile.
Scene description: """${body.scenePrompt}"""
Current image (for context, colours and lighting):
${clip(body.tileSvg)}
Regions to fill (coordinates in the same ${S}×${S} space):
${body.regions.map((r, i) => `${i + 1}. "${r.description}" — ${maskText(r.mask)}`).join('\n')}
Return one <g> containing, for each region, artwork depicting its description that fully covers that region (including an appropriate background behind the object so the region is opaque) and matches the scene's palette, perspective and lighting. Anything outside the regions will be discarded.
${v}`,
      };
    // P6 [model modify]~  tile_image + scene_prompt_2 → alternative_candidates
    case 'modify-branch':
      return {
        role: 'modify-branch', system: SYSTEM_IMAGE, output: 'image', width: S, height: S,
        prompt: `Create an alternative version of an existing ${S}×${S} scene tile from a revised description.
Previous description: """${body.previousPrompt}"""
Revised description: """${body.scenePrompt}"""
Current image:
${clip(body.tileSvg)}
Return a full image that keeps the current image's overall composition and layout but changes it to match the revised description.
${v}`,
      };
    // P7 [model generate]~  asset_prompt → asset_candidates
    case 'generate-asset':
      return {
        role: 'generate-asset', system: SYSTEM_IMAGE, output: 'image', width: S, height: S,
        prompt: `Paint a single reusable visual asset (an isolated object/character/building) on a ${S}×${S} canvas (viewBox 0 0 ${S} ${S}).
Asset description: """${body.assetPrompt}"""
The background must be fully transparent: no background rectangle, no ground plane beyond a small contact shadow. Centre the object and leave a margin of about 24 px.
${v}`,
      };
    // P8 [model modify]~  composite_canvas + asset_border + asset_blend_prompt → asset_blend_candidates
    case 'blend-asset': {
      const p = body.placement;
      return {
        role: 'blend-asset', system: SYSTEM_FRAGMENT, output: 'fragment', width: S, height: S,
        prompt: `An asset has been dragged onto a ${S}×${S} scene tile. Blend it into the scene by repainting the masked border area around it.
Scene description: """${body.scenePrompt}"""
How the asset should fit: """${body.blendPrompt}"""
Tile image underneath:
${clip(body.tileSvg, 20000)}
Asset (its own 512×512 canvas, scaled into x=${p.x}, y=${p.y}, w=${p.w}, h=${p.h} on the tile):
${clip(body.assetSvg, 12000)}
Border area to repaint: ${maskText(body.border)}
Return one <g> (in tile coordinates) with transitional artwork for the border area — ground contact, shadows cast in the scene's light direction, overlapping foliage/terrain/water, colour and lighting harmonisation — so the asset looks like it belongs. Paint opaque content that covers the border area. Anything outside the border area will be discarded.
${v}`,
      };
    }
    // P9/P10 [model compose]~  image_tiles + tile_layout + blend_prompt + blend_mask → world_image
    case 'compose-world':
      return {
        role: 'compose-world', system: SYSTEM_IMAGE, output: 'image', width: WORLD_W, height: WORLD_H,
        prompt: `Compose one seamless world image on a ${WORLD_W}×${WORLD_H} canvas (viewBox 0 0 ${WORLD_W} ${WORLD_H}).
Several scene tiles are placed on the canvas; they will be laid on top of your image with feathered edges. Your job is to fill the empty space between and around them so the scenes connect into one cohesive world.
Overall description connecting the scenes: """${body.blendPrompt}"""
Tiles (position on the canvas, description, and an excerpt of each tile's SVG for palette and content):
${body.tiles.map((t, i) => `${i + 1}. "${t.name}" at (x=${t.rect.x}, y=${t.rect.y}, w=${t.rect.w}, h=${t.rect.h}) — ${t.scenePrompt || '(no description)'}\n${clip(t.svg, 3500)}`).join('\n\n')}
Empty space to fill: ${maskText(body.blendMask)}
Paint the whole canvas: inside each tile's rectangle, paint something compatible with that tile (it will mostly be covered); in the empty space, paint terrain, sky, water, paths and transitions that continue the neighbouring tiles' content and colours into each other, following the overall description.
${v}`,
      };
  }
}
