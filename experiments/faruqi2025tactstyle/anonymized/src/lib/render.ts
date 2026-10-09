/** [tool_1 translate] spatial -> visual: hillshaded relief renders (r13, r21) and previews. */
import type { Stroke } from '../shared';
import type { Heightmap } from './heightmap';
import type { Frame, Region } from './tools';

const STOPS: [number, [number, number, number]][] = [
  [0.0, [40, 80, 120]],
  [0.12, [70, 120, 90]],
  [0.35, [120, 150, 90]],
  [0.6, [160, 140, 100]],
  [0.82, [140, 120, 110]],
  [1.0, [245, 245, 245]],
];

function tint(v: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, v));
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
      const f = (t - a) / (b - a);
      return [0, 1, 2].map((k) => ca[k] + (cb[k] - ca[k]) * f) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

/** Shaded relief pixels for a heightmap (or a sub-frame of it). */
export function reliefCanvas(hm: Heightmap, frame?: Frame, exaggeration = 6): HTMLCanvasElement {
  const f = frame ?? { x: 0, y: 0, w: hm.w, h: hm.h };
  const c = document.createElement('canvas');
  c.width = f.w;
  c.height = f.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(f.w, f.h);
  const at = (x: number, y: number) =>
    hm.data[Math.max(0, Math.min(hm.h - 1, y)) * hm.w + Math.max(0, Math.min(hm.w - 1, x))];
  const L = [-0.6, -0.6, 0.55];
  const ln = Math.hypot(...L);
  const scale = exaggeration * (hm.w / 128);
  for (let y = 0; y < f.h; y++)
    for (let x = 0; x < f.w; x++) {
      const gx = f.x + x, gy = f.y + y;
      const dx = (at(gx + 1, gy) - at(gx - 1, gy)) * scale;
      const dy = (at(gx, gy + 1) - at(gx, gy - 1)) * scale;
      const n = [-dx, -dy, 1];
      const nn = Math.hypot(...n);
      const shade = Math.max(0, (n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / (nn * ln));
      const [r, g, b] = tint(at(gx, gy));
      const s = 0.35 + 0.75 * shade;
      const i = (y * f.w + x) * 4;
      img.data[i] = Math.min(255, r * s);
      img.data[i + 1] = Math.min(255, g * s);
      img.data[i + 2] = Math.min(255, b * s);
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** [tool_1 translate] r12 -> r13 / r7 + r15* -> r21 */
export function tool1Render(hm: Heightmap, regions?: Region[], outSize = 512): string {
  const relief = reliefCanvas(hm);
  const c = document.createElement('canvas');
  c.width = c.height = outSize;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(relief, 0, 0, outSize, outSize);
  if (regions) {
    const k = outSize / hm.w;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.font = '11px system-ui';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (const r of regions) {
      ctx.strokeRect(r.x * k + 0.5, r.y * k + 0.5, r.w * k - 1, r.h * k - 1);
      ctx.fillText(String(r.id), r.x * k + 4, r.y * k + 13);
    }
  }
  return c.toDataURL('image/png');
}

export const STROKE_COLORS: Record<Stroke['kind'], string> = {
  ridge: '#ffffff',
  valley: '#111111',
  river: '#2f7bff',
  peak: '#ff8a1f',
};

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number, width = 6) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = ctx.fillStyle = STROKE_COLORS[s.kind];
    if (s.kind === 'peak' || s.points.length === 1) {
      for (const [x, y] of s.points) {
        ctx.beginPath();
        ctx.arc(x * w, y * h, width * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      continue;
    }
    ctx.lineWidth = s.kind === 'river' ? width * 0.7 : width;
    ctx.beginPath();
    s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
    ctx.stroke();
  }
}

/** Visual form of a sketch (r8 / r17): strokes on mid-grey, same convention as training sketches r3*. */
export function sketchToPng(strokes: Stroke[], size = 256): string {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  drawStrokes(ctx, strokes, size, size, size / 40);
  return c.toDataURL('image/png');
}

/** Preview of a conditioning state (r10 / r19): relief of the frame with the sketch overlaid. */
export function conditioningPreview(hm: Heightmap, frame: Frame, strokes: Stroke[], size = 256): string {
  const relief = reliefCanvas(hm, frame);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(relief, 0, 0, size, size);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, size, size);
  drawStrokes(ctx, strokes, size, size, size / 40);
  return c.toDataURL('image/png');
}
