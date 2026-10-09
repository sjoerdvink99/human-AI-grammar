// P4 tool_1 translate: r9_2 + r10 + r14 → r15 (heat-map layer image)
// P5 tool_1 translate: r9_2 + r10 + r14 → r16 (sample-track layer image)
// Each layer is rendered to its own canvas (the visual artifact) and composited over the base map.
import type { R9Sample, R10Field, R14Viewport } from '../state';
import { colorFor, cssColor } from './colormap';
import { applyViewport } from './viewport';

function layerCanvas(r14: R14Viewport, dpr: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.round(r14.width * dpr);
  c.height = Math.round(r14.height * dpr);
  const ctx = c.getContext('2d')!;
  applyViewport(ctx, r14);
  return [c, ctx];
}

const norm = (r10: R10Field, v: number) => (r10.max > r10.min ? (v - r10.min) / (r10.max - r10.min) : 0.5);

/** r15: interpolated field as a semi-transparent heat map; the newest filtered sample is ringed. */
export function renderHeatmap(r9_2: R9Sample[], r10: R10Field, r14: R14Viewport, dpr = 1, opacity = 0.65): HTMLCanvasElement {
  const [canvas, ctx] = layerCanvas(r14, dpr);
  if (!r10.cols) return canvas;
  const grid = document.createElement('canvas');
  grid.width = r10.cols;
  grid.height = r10.rows;
  const gctx = grid.getContext('2d')!;
  const img = gctx.createImageData(r10.cols, r10.rows);
  for (let r = 0; r < r10.rows; r++)
    for (let c = 0; c < r10.cols; c++) {
      const v = r10.values[r * r10.cols + c];
      const o = ((r10.rows - 1 - r) * r10.cols + c) * 4; // image row 0 = top = highest y
      if (Number.isNaN(v)) continue;
      const [R, G, B] = colorFor(norm(r10, v));
      img.data[o] = R;
      img.data[o + 1] = G;
      img.data[o + 2] = B;
      img.data[o + 3] = 255 * opacity;
    }
  gctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.save();
  ctx.translate(0, r10.rows * r10.cellSize);
  ctx.scale(r10.cellSize, -r10.cellSize);
  ctx.drawImage(grid, 0, 0);
  ctx.restore();
  const last = r9_2[r9_2.length - 1];
  if (last) {
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 2 / r14.scale;
    ctx.beginPath();
    ctx.arc(last.x, last.y, 0.8, 0, Math.PI * 2);
    ctx.stroke();
  }
  return canvas;
}

/** r16: filtered samples as dots on the robot's track, coloured by value, with the peak marked. */
export function renderTrack(r9_2: R9Sample[], r10: R10Field, r14: R14Viewport, dpr = 1): HTMLCanvasElement {
  const [canvas, ctx] = layerCanvas(r14, dpr);
  const px = 1 / r14.scale;
  ctx.lineWidth = 1 * px;
  ctx.strokeStyle = 'rgba(30,30,30,0.35)';
  ctx.beginPath();
  r9_2.forEach((s, i) => (i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y)));
  ctx.stroke();
  for (const s of r9_2) {
    ctx.fillStyle = cssColor(norm(r10, s.value));
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.arc(s.x, s.y, 3.5 * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (r10.peak) {
    const { x, y } = r10.peak;
    ctx.strokeStyle = '#7a0f5a';
    ctx.lineWidth = 2.5 * px;
    const s = 9 * px;
    ctx.beginPath();
    ctx.moveTo(x - s, y - s);
    ctx.lineTo(x + s, y + s);
    ctx.moveTo(x - s, y + s);
    ctx.lineTo(x + s, y - s);
    ctx.stroke();
  }
  return canvas;
}
