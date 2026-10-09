// [tool compose] of process 4: r16 + r1 + r5* + r19 -> r20 (annotated image + caption).
import type { Region, Snapshot, SnapshotLayer, SourceImage, TilePriority } from '../../shared/types.ts';
import { regionBBox } from '../../shared/tools.ts';
import { heatColor } from './color.ts';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

export async function composeSnapshot(
  region: Region, // r16
  image: SourceImage, // r1
  priorities: TilePriority[], // r5*
  grid: number,
  layer: SnapshotLayer, // r19
  description: string,
): Promise<Snapshot> {
  const img = await loadImage(image.url);
  const scale = Math.min(1, 1200 / image.width);
  const W = Math.round(image.width * scale);
  const H = Math.round(image.height * scale);
  const fontPx = Math.max(14, Math.round(W / 55));
  const captionH = Math.round(fontPx * 1.35 * 4 + fontPx);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H + captionH;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, W, H);

  if (layer === 'heatmap' || layer === 'both') {
    for (const p of priorities) {
      const [, r, c] = p.tileId.split('_').map(Number);
      const b = regionBBox({ row: r, col: c, span: 1 }, grid, W, H);
      ctx.fillStyle = heatColor(p.priority, 0.45);
      ctx.fillRect(b.x, b.y, b.w, b.h);
    }
  }
  const rb = regionBBox(region, grid, W, H);
  if (layer === 'outline' || layer === 'both') {
    ctx.lineWidth = Math.max(3, W / 250);
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(rb.x - 2, rb.y - 2, rb.w + 4, rb.h + 4);
    ctx.strokeStyle = '#d9480f';
    ctx.strokeRect(rb.x, rb.y, rb.w, rb.h);
  }

  const tile = priorities.find((p) => p.tileId === `t_${region.row}_${region.col}`);
  const caption = `${image.name} — ${description} Priority ${tile ? tile.priority.toFixed(2) : region.score.toFixed(2)}.`;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, H, W, captionH);
  ctx.fillStyle = '#1f2328';
  ctx.font = `${fontPx}px system-ui, sans-serif`;
  wrapText(ctx, caption, 12, H + fontPx * 1.4, W - 24, fontPx * 1.35, 4);

  return {
    id: crypto.randomUUID().slice(0, 8),
    regionId: region.id,
    layer,
    dataUrl: canvas.toDataURL('image/png'),
    caption,
    createdAt: new Date().toISOString(),
  };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number) {
  const words = text.split(' ');
  let line = '';
  let lines = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y);
      y += lh;
      line = w;
      if (++lines >= maxLines - 1) break;
    } else line = test;
  }
  ctx.fillText(line, x, y);
}
