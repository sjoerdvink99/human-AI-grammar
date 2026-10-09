import type { AttentionMap } from "../../shared/types.ts";

/** Colour ramp: transparent → blue → yellow → red. */
function ramp(v: number): [number, number, number, number] {
  const t = Math.max(0, Math.min(1, v));
  const r = t < 0.5 ? t * 2 * 255 : 255;
  const g = t < 0.5 ? t * 2 * 220 : (1 - (t - 0.5) * 2) * 220 + 20;
  const b = t < 0.5 ? (1 - t * 2) * 255 : 0;
  return [r, g, b, Math.round(Math.min(1, t * 1.4) * 200)];
}

/** Draw an attention map, smoothly upscaled, onto a canvas. */
export function drawHeatmap(canvas: HTMLCanvasElement, map: AttentionMap | null) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!map) return;
  const n = map.length;
  const small = document.createElement("canvas");
  small.width = n;
  small.height = n;
  const sctx = small.getContext("2d")!;
  const img = sctx.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const [r, g, b, a] = ramp(map[y][x]);
      const o = (y * n + x) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = a;
    }
  sctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
}
