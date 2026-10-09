// Process 2 — Score-guided image refinement: the model step and the pipeline around it.
import { PNG } from 'pngjs';
import type { GridLayout, InpaintSettings, View, Viewpoint } from '../shared/types';
import { VIEWPOINT_SPECS } from '../shared/types';
import { TILE, feather, maskBoundingBox, maskChannel, pngToDataUrl, readPng, svgToPng } from './images';
import { callModel } from './model';
import { composeGrid, composeViews, decomposeGrid } from './tool2';

export function clampSettings(s: Partial<InpaintSettings>): InpaintSettings {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    strength: Math.min(1, Math.max(0.05, num(s.strength, 0.9))),
    steps: Math.round(Math.min(3, Math.max(1, num(s.steps, 1)))),
    feather: Math.round(Math.min(24, Math.max(0, num(s.feather, 4)))),
  };
}

/**
 * Composite the model's overlay into the base image ONLY where the mask is set.
 * This enforces the inpainting constraint in code: pixels outside the mask never change.
 */
export function compositeInMask(base: PNG, overlay: PNG, mask: Float32Array, strength: number): PNG {
  const out = new PNG({ width: base.width, height: base.height });
  base.data.copy(out.data);
  for (let i = 0; i < mask.length; i++) {
    const a = mask[i] * strength * (overlay.data[i * 4 + 3] / 255);
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = Math.round(base.data[i * 4 + c] * (1 - a) + overlay.data[i * 4 + c] * a);
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

/**
 * [model_4 modify]~ : image_grid + grid_mask + inpaint_prompt + settings → edited_grid.
 * Stand-in for a diffusion inpainting model: the model sees the grid and its mask and draws an SVG overlay
 * for the masked regions (consistent across the tiles); the overlay is composited only inside the (feathered) mask.
 * settings.steps = number of passes, each pass sees the previous result.
 */
export async function inpaintGrid(imageGrid: Buffer, gridMask: Buffer, layout: GridLayout, inpaintPrompt: string, settings: InpaintSettings): Promise<Buffer> {
  const maskPng = readPng(gridMask);
  const W = maskPng.width;
  const H = maskPng.height;
  const hard = maskChannel(maskPng);
  const soft = feather(hard, W, H, settings.feather);
  const regions = layout.cells
    .map((c) => {
      const bb = maskBoundingBox(hard, W, c.x, c.y, TILE, TILE);
      return `- tile "${VIEWPOINT_SPECS[c.viewpoint].label} view" occupies x ${c.x}–${c.x + TILE}, y ${c.y}–${c.y + TILE}; ` +
        (bb ? `masked region bounding box x ${bb.x}–${bb.x + bb.w}, y ${bb.y}–${bb.y + bb.h}` : 'no masked region (leave unchanged)');
    })
    .join('\n');
  if (!soft.some((v) => v > 0)) throw new Error('draw a mask on at least one selected view');

  let current = readPng(imageGrid);
  for (let pass = 1; pass <= settings.steps; pass++) {
    const out = await callModel<{ svg: string }>({
      role: `model_4 modify (pass ${pass}/${settings.steps})`,
      system:
        'You are an image inpainting model. You repaint only the masked regions of an image grid so that the edit matches the instruction and blends seamlessly with the surrounding pixels, keeping the object consistent across all tiles (they are views of the same object).',
      prompt: `grid.png is a ${W}×${H} grid of views of one object. grid_mask.png has the same size: WHITE pixels are the regions to repaint, BLACK pixels must stay as they are.

Tiles and masked regions (pixel coordinates in the grid):
${regions}

Instruction for the masked regions: """${inpaintPrompt}"""

Return one SVG document with viewBox="0 0 ${W} ${H}" and a TRANSPARENT background (no full-size background rect). Draw only the new content for the masked regions, at the exact grid coordinates, matching the lighting, colours and drawing style of the existing tiles. Make the change consistent across tiles according to each tile's viewpoint. Cover the whole masked area of each region with your repaint (fill any gap the edit leaves with the surrounding colours). Use only basic SVG elements; no text, images or scripts.${pass > 1 ? '\nThis is a refinement pass: grid.png already contains the previous attempt — improve it.' : ''}`,
      schema: { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] },
      images: [
        { name: 'grid.png', data: PNG.sync.write(current) },
        { name: 'grid_mask.png', data: gridMask },
      ],
      timeoutMs: 600_000,
    });
    const overlay = readPng(svgToPng(out.svg, W, H));
    current = compositeInMask(current, overlay, soft, settings.strength);
  }
  return PNG.sync.write(current);
}

/** Runs P2.3 → P2.6 and returns every intermediate representation so the UI can show them. */
export async function refine(views: View[], selected: Viewpoint[], masks: Partial<Record<Viewpoint, string>>, inpaintPrompt: string, rawSettings: Partial<InpaintSettings>) {
  if (!inpaintPrompt.trim()) throw new Error('inpaint prompt is required');
  const settings = clampSettings(rawSettings);
  const { imageGrid, gridMask, layout } = composeGrid(views, selected, masks); // [tool_2 compose]
  const editedGrid = await inpaintGrid(imageGrid, gridMask, layout, inpaintPrompt, settings); // [model_4 modify]~
  const editedViews = decomposeGrid(editedGrid, layout); // [tool_2 decompose]
  const views2 = composeViews(views, editedViews); // [tool_2 compose]
  return {
    imageGrid: pngToDataUrl(imageGrid),
    gridMask: pngToDataUrl(gridMask),
    editedGrid: pngToDataUrl(editedGrid),
    editedViews,
    views2,
    settings,
  };
}
