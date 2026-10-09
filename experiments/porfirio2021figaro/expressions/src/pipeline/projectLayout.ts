import type { Layout, ProjectedLayout } from '../types';

/**
 * [tool_1 translate] layout_1 -> projected_layout_1
 * Renders the layout as the image a projector would cast onto the table:
 * black where no light falls, bright region outlines and names.
 */
export function projectLayout(layout: Layout, scale = 1): ProjectedLayout {
  const canvas = document.createElement('canvas');
  canvas.width = layout.width * scale;
  canvas.height = layout.height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.scale(scale, scale);
  ctx.fillStyle = '#0b0d12';
  ctx.fillRect(0, 0, layout.width, layout.height);
  // faint calibration grid
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= layout.width; x += 50) line(ctx, x, 0, x, layout.height);
  for (let y = 0; y <= layout.height; y += 50) line(ctx, 0, y, layout.width, y);
  for (const r of layout.regions) {
    ctx.fillStyle = hexA(r.color, 0.22);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
    ctx.setLineDash([]);
    ctx.fillStyle = r.color;
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(r.name, r.x + 10, r.y + 8);
  }
  // calibration corner marks
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  const m = 14;
  for (const [cx, cy, dx, dy] of [
    [2, 2, 1, 1],
    [layout.width - 2, 2, -1, 1],
    [2, layout.height - 2, 1, -1],
    [layout.width - 2, layout.height - 2, -1, -1],
  ]) {
    line(ctx, cx, cy, cx + dx * m, cy);
    line(ctx, cx, cy, cx, cy + dy * m);
  }
  return canvas.toDataURL('image/png');
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
