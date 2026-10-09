// tool_2: multi-view image grid assembly (compose) and extraction (decompose). Deterministic.
import { PNG } from 'pngjs';
import type { GridLayout, View, Viewpoint } from '../shared/types';
import { TILE, blank, blit, dataUrlToBuffer, maskChannel, normalizeTile, pngToDataUrl, readPng } from './images';

export function gridLayout(viewpoints: Viewpoint[]): GridLayout {
  const n = viewpoints.length;
  const cols = n <= 3 ? n : n === 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  return {
    tile: TILE,
    cols,
    rows,
    cells: viewpoints.map((viewpoint, i) => ({ viewpoint, x: (i % cols) * TILE, y: Math.floor(i / cols) * TILE })),
  };
}

/**
 * [tool_2 compose] (P2.3): views + selected_views + masks → image_grid + grid_mask.
 */
export function composeGrid(views: View[], selected: Viewpoint[], masks: Partial<Record<Viewpoint, string>>) {
  if (!selected.length) throw new Error('select at least one view');
  const layout = gridLayout(selected);
  const W = layout.cols * TILE;
  const H = layout.rows * TILE;
  const grid = blank(W, H);
  const mask = blank(W, H, 255, [0, 0, 0]);
  for (const cell of layout.cells) {
    const view = views.find((v) => v.viewpoint === cell.viewpoint);
    if (!view) throw new Error(`no view for ${cell.viewpoint}`);
    blit(normalizeTile(dataUrlToBuffer(view.png).data), grid, 0, 0, cell.x, cell.y, TILE, TILE);
    const m = masks[cell.viewpoint];
    if (m) {
      const mp = readPng(dataUrlToBuffer(m).data);
      const ch = maskChannel(mp);
      for (let y = 0; y < TILE; y++) {
        for (let x = 0; x < TILE; x++) {
          const sx = Math.floor((x * mp.width) / TILE);
          const sy = Math.floor((y * mp.height) / TILE);
          const v = Math.round(ch[sy * mp.width + sx] * 255);
          const di = ((cell.y + y) * W + cell.x + x) * 4;
          mask.data[di] = mask.data[di + 1] = mask.data[di + 2] = v;
        }
      }
    }
  }
  return { imageGrid: PNG.sync.write(grid), gridMask: PNG.sync.write(mask), layout };
}

/**
 * [tool_2 decompose] (P2.5): edited_grid → edited_views (tiles cut back out).
 */
export function decomposeGrid(editedGrid: Buffer, layout: GridLayout): View[] {
  const g = readPng(editedGrid);
  return layout.cells.map((cell) => {
    const tile = blank(TILE, TILE);
    blit(g, tile, cell.x, cell.y, 0, 0, TILE, TILE);
    return { viewpoint: cell.viewpoint, png: pngToDataUrl(PNG.sync.write(tile)) };
  });
}

/**
 * [tool_2 compose] (P2.6): views_1 + edited_views → views_2 (edited views substituted in place).
 */
export function composeViews(views: View[], edited: View[]): View[] {
  return views.map((v) => edited.find((e) => e.viewpoint === v.viewpoint) ?? v);
}
