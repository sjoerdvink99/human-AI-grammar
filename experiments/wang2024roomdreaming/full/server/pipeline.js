// @ts-check
// Model steps of the design. One prompt per operation, built only from the
// representations present in the state preceding that step.
import { callModel } from './model.js';
import {
  SEGMENT_LABELS, STRUCTURAL_LABELS, DEPTH_ROWS, DEPTH_COLS,
  parseJsonFromText, validateSegmentation, validateDepth, validateDirections, sanitizeSvg,
} from './tools.js';

/** Retry a generate-and-validate step a couple of times before failing. */
async function withRetries(fn, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(i); } catch (e) { last = e; console.warn('[retry]', String(e)); }
  }
  throw last;
}

const round3 = (n) => Math.round(n * 1000) / 1000;

/** Short text summary of segmentation_map for prompts. */
function describeSegments(seg) {
  return seg.segments.map((s, i) => `${i + 1}. ${s.label}: ${JSON.stringify(s.polygon.map((p) => p.map(round3)))}`).join('\n');
}
function depthToText(depth) {
  return depth.values.map((r) => r.map((v) => v.toFixed(2)).join(' ')).join('\n');
}

// ---- Process 1 ---------------------------------------------------------------

/** model_1 extract: room_image_1 -> segmentation_map_1 */
export async function extractSegmentation(roomImage) {
  return withRetries(async () => {
    const text = await callModel({
      role: 'model_1',
      system: 'You are a semantic segmentation model for interior photographs. You output only JSON, no prose.',
      prompt: `Segment the room photograph into its elements.
Image size: ${roomImage.width}x${roomImage.height} pixels.
Return JSON: {"segments":[{"label":"<label>","polygon":[[x,y],...]}]}
- label must be one of: ${SEGMENT_LABELS.join(', ')}
- coordinates are normalized 0..1 (x from the left edge, y from the top edge)
- trace each region's outline with 4-12 points; cover walls, floor, ceiling, windows, doors and every major piece of furniture
- list large background regions (walls, floor, ceiling) first and smaller objects after, so later polygons draw on top`,
      imagePaths: [roomImage.path],
    });
    return validateSegmentation(parseJsonFromText(text));
  });
}

/** model_2 extract: room_image_1 + segmentation_map_1 -> depth_map_1 */
export async function extractDepth(roomImage, segmentation) {
  return withRetries(async () => {
    const text = await callModel({
      role: 'model_2',
      system: 'You are a monocular depth estimation model for interior photographs. You output only JSON, no prose.',
      prompt: `Estimate relative depth for the room photograph as a ${DEPTH_ROWS}x${DEPTH_COLS} grid (rows top to bottom, columns left to right).
Each value is relative distance from the camera in 0..1 (0 = nearest, 1 = farthest point in the room).
Detected regions (normalized polygons) to help you:
${describeSegments(segmentation)}
Return JSON: {"values":[[${DEPTH_COLS} numbers], ... ${DEPTH_ROWS} rows]}`,
      imagePaths: [roomImage.path],
    });
    return validateDepth(parseJsonFromText(text));
  });
}

// ---- Processes 2 and 3 --------------------------------------------------------

/**
 * model_3 expand~: (room_image_1?) + segmentation + depth + requirements + controls + preferred_prompts -> new_directions
 * The room image is only part of the state in process 2, so it is only passed there.
 */
export async function expandDirections({ roomImage, segmentation, depth, requirements, controls, preferredPrompts, count }) {
  const labels = [...new Set(segmentation.segments.map((s) => s.label))];
  const depths = depth.values.flat();
  const depthRange = `${Math.min(...depths).toFixed(2)}–${Math.max(...depths).toFixed(2)}`;
  return withRetries(async () => {
    const text = await callModel({
      role: 'model_3',
      system: 'You are an interior design language model that proposes fresh, concrete design directions. You output only JSON.',
      prompt: `Propose ${count} distinct new interior design directions for this room.
Room elements detected: ${labels.join(', ')}. Relative depth range ${depthRange} (${depths.length} cells).
User requirements: ${requirements.trim() || '(none — be diverse)'}
Adherence to the existing room (0 = free, 1 = strict): ${controls.adherence.toFixed(2)}
Directions the user already prefers (explore NEW territory that still respects the requirements; do not repeat these):
${preferredPrompts.length ? preferredPrompts.map((p) => `- ${p.direction || p.prompt}`).join('\n') : '- (none yet)'}
Each direction is one phrase of 8-20 words naming a style, palette, materials and a signature furniture or lighting idea.
Return JSON: {"directions":["...", ...]}`,
      imagePaths: roomImage ? [roomImage.path] : [],
    });
    return validateDirections(parseJsonFromText(text), count);
  });
}

/**
 * model_4 generate~: segmentation + depth + controls + image_prompt -> design (SVG rendering)
 * Conditioning: structural polygons are given as geometry to follow; depth drives shading.
 */
export async function generateDesign({ segmentation, depth, controls, imagePrompt, width, height }) {
  const W = 800;
  const H = Math.round((W * height) / width);
  const strict = controls.adherence;
  const keep = strict >= 0.5
    ? segmentation.segments
    : segmentation.segments.filter((s) => STRUCTURAL_LABELS.includes(s.label));
  const geometry = keep.map((s) => `${s.label}: ${s.polygon.map(([x, y]) => `${Math.round(x * W)},${Math.round(y * H)}`).join(' ')}`).join('\n');
  return withRetries(async () => {
    const text = await callModel({
      role: 'model_4',
      system: 'You are an interior-design image generation model conditioned on a segmentation map and a depth map. You render images as a single self-contained SVG document and output nothing else.',
      prompt: `Render this interior design: ${imagePrompt}

Canvas: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">.
Segmentation conditioning (pixel polygons on this canvas). Adherence ${strict.toFixed(2)} (0 = loose, 1 = exact):
${geometry}
Depth conditioning (${DEPTH_ROWS}x${DEPTH_COLS} grid, 0 = near, 1 = far), use it for perspective, scale and shading (farther = smaller, softer, slightly hazier):
${depthToText(depth)}

Requirements for the rendering:
- Fill the whole canvas. Draw walls/floor/ceiling first along the given polygons, then windows/doors, then furniture and decor.
- Aim for a photorealistic look: linearGradient/radialGradient lighting, soft shadows (blur filters allowed), material textures via patterns, consistent light from the windows.
- Express the style, palette and materials of the design text clearly; include at least 6 furniture/decor objects.
- No text, no <script>, no external images or fonts. Keep it under 18 KB.
Output only the SVG.`,
    });
    return sanitizeSvg(text);
  });
}
