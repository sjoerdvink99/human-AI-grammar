// One prompt per [model …] operation in design.json. Each is built only from the representations
// in the state that precedes the operation.
import type { Mask } from '../src/shared/types.ts';

export const SYSTEM_PAINTER = `You are an illustrator who paints images by writing SVG code.
Rules for every image you produce:
- Reply with exactly ONE complete SVG document and nothing else (no markdown fences, no commentary).
- Root element: <svg xmlns="http://www.w3.org/2000/svg" viewBox="..."> using the viewBox you are told.
- Use only vector shapes, paths, gradients, patterns and filters. No <image>, no <script>, no <foreignObject>, no external URLs, no <text> unless explicitly asked.
- Rich, painterly, illustrative look: layered shapes, gradients for sky/light, depth through overlap and atmospheric colour.
- Keep the document under about 9000 characters.`;

const VARIANTS = [
  'Use the most natural interpretation.',
  'Make this a clearly different candidate: change the composition and viewpoint.',
  'Make this a clearly different candidate: change the colour palette, time of day and lighting.',
  'Make this a clearly different candidate: change the level of detail and the arrangement of elements.',
];
export const variantHint = (k: number) => VARIANTS[k % VARIANTS.length];

const TILE_RULES = `The image is a square world TILE (viewBox 0 0 512 512). It must be full-bleed: cover the whole canvas edge to edge with scenery (no borders, frames or vignettes) so it can later be placed next to other tiles.`;

const fmtMasks = (masks: Mask[]) =>
  masks
    .map((m, i) => m.rects.map((q) => `  region ${i + 1}: x=${Math.round(q.x)} y=${Math.round(q.y)} w=${Math.round(q.w)} h=${Math.round(q.h)} → "${q.label ?? ''}"`).join('\n'))
    .join('\n');

export const prompts = {
  /** P1 [model generate]~ : scene_prompt_1 → tile_candidates_1 */
  generateTile: (scenePrompt: string, k: number) =>
    `${TILE_RULES}\nScene: ${scenePrompt}\n${variantHint(k)}`,

  /** P2 [model generate]~ : sketch_prompt_1 + sketch_1 → sketch_candidates_1 */
  generateFromSketch: (sketchPrompt: string, sketchSvg: string, k: number) =>
    `${TILE_RULES}
The user drew a rough sketch (SVG strokes on a 512x512 canvas) to show layout, shapes and colours. Turn it into a finished illustration: keep the positions, rough shapes and colour intent of the strokes, but render them as real scenery matching the description.
Description: ${sketchPrompt || '(none — infer from the sketch)'}
Sketch:
${sketchSvg}
${variantHint(k)}`,

  /** P3 [model modify]~ : tile_image_1 + scene_prompt_1 + sketch_2 → sketch_candidates_2 */
  modifyWithSketch: (tileSvg: string, scenePrompt: string, sketchSvg: string, k: number) =>
    `${TILE_RULES}
Here is an existing tile (scene: "${scenePrompt}"):
${tileSvg}

The user sketched over it (strokes in the same 512x512 coordinates). Each stroke indicates something to add or change at that location; its colour hints at the intended material. Produce the revised tile: keep everything the sketch does not touch as close to the original as possible, and integrate the sketched changes naturally into the scene.
Sketch:
${sketchSvg}
${variantHint(k)}`,

  /** P4 [model modify]~ : tile_image_1 + scene_prompt_1 + region_descriptions_1* + region_masks_1* → region_candidates_1 */
  modifyRegions: (tileSvg: string, scenePrompt: string, masks: Mask[], k: number) =>
    `${TILE_RULES}
Here is an existing tile (scene: "${scenePrompt}"):
${tileSvg}

Repaint ONLY the following rectangular regions (coordinates in the 512x512 viewBox) so that each shows what its description says, blending with the surroundings at the region edges:
${fmtMasks(masks)}
Return the whole tile. Anything outside the regions will be discarded and replaced by the original, so keep it identical to the original.
${variantHint(k)}`,

  /** P6 [model modify]~ : tile_image_1 + scene_prompt_2 → alternative_candidates_1 */
  modifyAlternative: (tileSvg: string, newPrompt: string, k: number) =>
    `${TILE_RULES}
Here is an existing tile:
${tileSvg}

Create an alternative version of this tile that follows this revised scene description while keeping the overall layout of the original where it does not conflict:
Revised scene: ${newPrompt}
${variantHint(k)}`,

  /** P7 [model generate]~ : asset_prompt_1 → asset_candidates_1 */
  generateAsset: (assetPrompt: string, k: number) =>
    `Paint a single isolated ASSET (an object or character) to be placed onto scenery later. viewBox 0 0 512 512. TRANSPARENT background: do not paint any background, ground plane, frame or sky — only the object itself, centred, filling roughly 80% of the canvas, with a soft contact shadow at most.
Asset: ${assetPrompt}
${variantHint(k)}`,

  /** P8 [model modify]~ : composite_canvas_1 + asset_border_1 + asset_blend_prompt_1 → asset_blend_candidates_1 */
  blendAsset: (compositeSvg: string, border: Mask, blendPrompt: string, k: number) =>
    `${TILE_RULES}
Here is a tile with an asset pasted on top (nested <svg> elements):
${compositeSvg}

The pasted asset looks cut-and-pasted. Repaint the BORDER zone around it so the asset sits naturally in the scene (ground contact, shadows, lighting, overlapping foliage, matching colours). Border zone rectangles:
${fmtMasks([border])}
Blending instructions: ${blendPrompt || 'make the asset look like it belongs in the scene'}
Return the whole 512x512 image (tile + asset + your blending). Only the border zone will be used; everything else is kept from the input.
${variantHint(k)}`,

  /** P9/P10 [model compose]~ : image_tiles_1* + tile_layout + blend_prompt_1 + blend_mask → world_image */
  composeWorld: (
    tiles: { col: number; row: number; svg: string; prompt: string }[],
    width: number,
    height: number,
    mask: Mask,
    blendPrompt: string,
  ) =>
    `You are composing a WORLD MAP from square tiles of 512x512 each, placed on a grid. The world viewBox is 0 0 ${width} ${height}.
Tiles (top-left of tile at x=col*512, y=row*512):
${tiles.map((t) => `--- tile at col ${t.col}, row ${t.row} (scene: "${t.prompt}"):\n${t.svg}`).join('\n')}

Where tiles meet there are hard seams. Paint the SEAM bands below so that neighbouring tiles flow into each other continuously (continue terrain, rivers, roads, horizon and colours across the seam, match the lighting on both sides):
${fmtMasks([mask])}
Blending instructions: ${blendPrompt || 'make the transitions seamless and natural'}
Return one SVG with viewBox="0 0 ${width} ${height}". Only the seam bands will be used (the tiles themselves are kept exactly), so concentrate your detail inside the bands and make their content match the tiles at the band edges.`,
};
