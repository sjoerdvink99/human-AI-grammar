// Process 2: human-guided masked inpainting of selected views, done on a composed grid for cross-view consistency.
import type { InpaintSettings, Project, Round, Step, View } from '../shared/types.ts';
import { callModel } from './model.ts';
import { SIZE, extractSvgById, pngToDataUrl, prefixIds, renderPng, sanitizeSvg, svgParts, tintMask } from './svg.ts';
import { filePath, runStep, save, writeFile } from './store.ts';
import fs from 'node:fs';

export const P2_STEPS: Omit<Step, 'status'>[] = [
  { key: 'tool_2 compose grid', label: 'Compose image grid + mask' },
  { key: 'model_4 modify', label: 'Inpaint grid' },
  { key: 'tool_2 decompose', label: 'Split grid into views' },
  { key: 'tool_2 compose views', label: 'Merge edited views' },
];

export interface MaskInfo {
  png: Buffer;
  bbox: [number, number, number, number];
}

const CELL = (j: number) => `cell-${j}`;

// ---- tool_2 compose : selected views + masks -> image_grid + grid_mask ----
export function composeGrid(views: View[], masks: MaskInfo[]) {
  const k = views.length;
  const W = SIZE * k;
  const cells = views
    .map((v, j) => {
      const { viewBox, inner } = svgParts(v.svg);
      return `<svg id='${CELL(j)}' x='${j * SIZE}' y='0' width='${SIZE}' height='${SIZE}' viewBox='${viewBox}'>${prefixIds(inner, `c${j}_`)}</svg>`;
    })
    .join('\n');
  const gridSvg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${SIZE}" width="${W}" height="${SIZE}">\n${cells}\n</svg>`;
  const maskSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${SIZE}" width="${W}" height="${SIZE}"><rect width="${W}" height="${SIZE}" fill="black"/>${masks
    .map((m, j) => `<image x="${j * SIZE}" y="0" width="${SIZE}" height="${SIZE}" href="${pngToDataUrl(m.png)}"/>`)
    .join('')}</svg>`;
  const overlaySvg = gridSvg.replace(
    /<\/svg>\s*$/,
    masks.map((m, j) => `<image x="${j * SIZE}" y="0" width="${SIZE}" height="${SIZE}" href="${pngToDataUrl(tintMask(m.png))}"/>`).join('') +
      Array.from({ length: k - 1 }, (_, j) => `<line x1="${(j + 1) * SIZE}" y1="0" x2="${(j + 1) * SIZE}" y2="${SIZE}" stroke="#888" stroke-width="2"/>`).join('') +
      '</svg>',
  );
  const boxes = masks.map((m, j) => {
    const [x0, y0, x1, y1] = m.bbox;
    return { cell: CELL(j), gridBox: [x0 + j * SIZE, y0, x1 + j * SIZE, y1] as [number, number, number, number], cellBox: m.bbox };
  });
  return {
    gridSvg,
    gridPng: renderPng(gridSvg, W),
    gridMaskPng: renderPng(maskSvg, W),
    overlayPng: renderPng(overlaySvg, W),
    boxes,
  };
}

const STRENGTH: Record<InpaintSettings['strength'], string> = {
  subtle: 'Make the smallest change that satisfies the instruction; keep existing shapes and colours where possible.',
  moderate: 'Redraw the masked areas as needed to satisfy the instruction, keeping the overall style.',
  strong: 'Freely redraw everything inside the masked areas to satisfy the instruction.',
};

// ---- model_4 modify~ : image_grid + grid_mask + inpaint_prompt + settings -> edited_grid ----
export async function inpaintGrid(
  grid: ReturnType<typeof composeGrid>,
  gridPngPath: string,
  overlayPngPath: string,
  k: number,
  inpaintPrompt: string,
  settings: InpaintSettings,
): Promise<{ editedGridSvg: string; editedViews: string[] }> {
  const W = SIZE * k;
  return callModel({
    role: 'model_4 modify',
    model: settings.model,
    images: [gridPngPath, overlayPngPath],
    timeoutMs: 15 * 60_000,
    system:
      'You are an SVG inpainting model. You receive a grid of views of one object (side by side, each a nested <svg id="cell-N">) and a mask. ' +
      'You edit only what lies inside the masked regions and return the full edited grid SVG. Anything outside the mask will be discarded, so focus your changes there. ' +
      'Keep the nested <svg id="cell-N"> elements, their x/y/width/height/viewBox attributes, and their order exactly as given.',
    prompt:
      `Image 1 is the current grid (${k} cell${k > 1 ? 's' : ''}, each ${SIZE}x${SIZE}, total ${W}x${SIZE}). Image 2 is the same grid with the mask shown in translucent red.\n` +
      `Mask bounding boxes [x0,y0,x1,y1] in each cell's own pixel coordinates (${SIZE}x${SIZE} canvas; the cell viewBox maps onto it):\n` +
      grid.boxes.map((b) => `- ${b.cell}: ${JSON.stringify(b.cellBox)}`).join('\n') +
      `\n\nEdit instruction: ${inpaintPrompt}\nStrength: ${settings.strength}. ${STRENGTH[settings.strength]}\n` +
      (settings.crossViewConsistency && k > 1
        ? 'The cells are different viewpoints of the same object: make the edits consistent across all cells (same parts, colours and proportions, rotated for each view).\n'
        : '') +
      `\nCurrent grid SVG source:\n${grid.gridSvg}\n\n` +
      `Return JSON: {"svg":"<svg ...>...</svg>"} containing the full edited grid with all ${k} <svg id='cell-N'> elements. Use single quotes for attribute values.`,
    validate: (v) => {
      const raw = String((v as { svg?: unknown })?.svg ?? '');
      const editedGridSvg = sanitizeSvg(raw, W, SIZE);
      return { editedGridSvg, editedViews: splitGrid(editedGridSvg, k) };
    },
  });
}

// ---- tool_2 decompose : edited_grid -> edited_views* ----
export function splitGrid(gridSvg: string, k: number): string[] {
  return Array.from({ length: k }, (_, j) => {
    const cell = extractSvgById(gridSvg, CELL(j));
    if (!cell) throw new Error(`edited grid is missing <svg id='${CELL(j)}'>`);
    const { viewBox, inner } = svgParts(cell);
    return sanitizeSvg(`<svg viewBox='${viewBox}'>${inner}</svg>`);
  });
}

// ---- tool_2 compose : views_1 + edited_views (+ masks) -> views_2 ----
/** Masked composite: original everywhere, edited view only where the mask is white. */
export function mergeViews(views: View[], selected: number[], editedViews: string[], masks: MaskInfo[]): View[] {
  return views.map((v) => {
    const j = selected.indexOf(v.index);
    if (j < 0) return v;
    const orig = svgParts(v.svg);
    const edit = svgParts(editedViews[j]);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">` +
      `<defs><mask id="inpaint_mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${SIZE}" height="${SIZE}"><image width="${SIZE}" height="${SIZE}" href="${pngToDataUrl(masks[j].png)}"/></mask></defs>` +
      `<svg x="0" y="0" width="${SIZE}" height="${SIZE}" viewBox="${orig.viewBox}">${prefixIds(orig.inner, 'o_')}</svg>` +
      `<g mask="url(#inpaint_mask)"><rect width="${SIZE}" height="${SIZE}" fill="white"/><svg x="0" y="0" width="${SIZE}" height="${SIZE}" viewBox="${edit.viewBox}">${prefixIds(edit.inner, 'e_')}</svg></g>` +
      `</svg>`;
    return { ...v, svg };
  });
}

export async function runRound(p: Project, round: Round, masks: MaskInfo[]): Promise<void> {
  const s = round.steps;
  const views1 = p.p1.views!;
  const selViews = round.selectedViews.map((i) => views1[i]);
  const tag = `r${round.id}`;
  try {
    const grid = await runStep(p, s, 'tool_2 compose grid', () => {
      const g = composeGrid(selViews, masks);
      round.imageGridFile = writeFile(p.id, `${tag}-image_grid.png`, g.gridPng);
      round.gridMaskFile = writeFile(p.id, `${tag}-grid_mask.png`, g.gridMaskPng);
      writeFile(p.id, `${tag}-grid_overlay.png`, g.overlayPng);
      writeFile(p.id, `${tag}-image_grid.svg`, g.gridSvg);
      return g;
    });
    const { editedGridSvg, editedViews } = await runStep(p, s, 'model_4 modify', () =>
      inpaintGrid(grid, filePath(p.id, round.imageGridFile!), filePath(p.id, `${tag}-grid_overlay.png`), selViews.length, round.inpaintPrompt, round.settings),
    );
    writeFile(p.id, `${tag}-edited_grid.svg`, editedGridSvg);
    round.editedGridFile = writeFile(p.id, `${tag}-edited_grid.png`, renderPng(editedGridSvg, SIZE * selViews.length));
    // splitGrid already ran inside validation (so a broken grid is retried); record it as its own step.
    round.editedViews = await runStep(p, s, 'tool_2 decompose', () => editedViews);
    round.views2 = await runStep(p, s, 'tool_2 compose views', () => mergeViews(views1, round.selectedViews, editedViews, masks));
    round.status = 'review';
  } catch (e) {
    round.status = 'error';
    round.error = (e as Error).message;
  }
  save(p);
}

export function readMask(projectId: string, file: string): Buffer {
  return fs.readFileSync(filePath(projectId, file));
}
