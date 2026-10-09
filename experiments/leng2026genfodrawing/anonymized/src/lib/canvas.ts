// tool_2: deterministic image operations (cut-out rendering, composition, geometry, crops).
import type { Box, Layout, ProductMask } from "../../shared/schemas.ts";
import type { ProductCutout } from "../state.ts";

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("could not load image"));
    img.src = url;
  });
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Downscale an uploaded photo so requests stay small. */
export async function normalizeUpload(file: File, maxSide = 1400): Promise<{ url: string; w: number; h: number }> {
  const url = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  const img = await loadImage(url);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(img, 0, 0, w, h);
  return { url: c.toDataURL("image/jpeg", 0.9), w, h };
}

/** Part of P1.2: rasterise the model_1 polygon into the transparent cut-out r3. */
export async function cutoutFromPolygon(sourceUrl: string, srcW: number, srcH: number, mask: ProductMask): Promise<ProductCutout> {
  const img = await loadImage(sourceUrl);
  const pts = mask.polygon.map((p) => ({ x: p.x * srcW, y: p.y * srcH }));
  const minX = Math.floor(Math.min(...pts.map((p) => p.x))), maxX = Math.ceil(Math.max(...pts.map((p) => p.x)));
  const minY = Math.floor(Math.min(...pts.map((p) => p.y))), maxY = Math.ceil(Math.max(...pts.map((p) => p.y)));
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x - minX, p.y - minY) : ctx.moveTo(p.x - minX, p.y - minY)));
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, -minX, -minY);
  return { url: c.toDataURL("image/png"), w, h, offsetX: minX, offsetY: minY, srcW, srcH };
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const t = line ? `${line} ${word}` : word;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = word; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws text inside a box, choosing the largest font size that fits. */
export function drawTextBox(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, align: CanvasTextAlign, color: string, bold: boolean) {
  let size = Math.min(h, 160);
  let lines: string[] = [];
  for (; size > 8; size -= 2) {
    ctx.font = `${bold ? 800 : 500} ${size}px "Helvetica Neue", Arial, sans-serif`;
    lines = wrapLines(ctx, text, w);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (lines.length * size * 1.15 <= h && widest <= w) break;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  const tx = align === "left" ? x : align === "right" ? x + w : x + w / 2;
  const totalH = lines.length * size * 1.15;
  lines.forEach((l, i) => ctx.fillText(l, tx, y + (h - totalH) / 2 + i * size * 1.15));
}

/** tool_2 compose (P1.23): r24 + r3 + layout → r25 poster PNG. */
export async function composePoster(opts: { background: string; product: ProductCutout; layout: Layout; width: number; height: number }): Promise<string> {
  const { width: W, height: H } = opts;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  const bg = await loadImage(svgToDataUrl(opts.background));
  ctx.drawImage(bg, 0, 0, W, H);
  const prod = await loadImage(opts.product.url);
  for (const b of opts.layout.boxes) {
    const x = b.x * W, y = b.y * H, w = b.w * W, h = b.h * H;
    if (b.role === "product") {
      const s = Math.min(w / prod.width, h / prod.height);
      const pw = prod.width * s, ph = prod.height * s;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.25)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
      ctx.drawImage(prod, x + (w - pw) / 2, y + (h - ph) / 2, pw, ph);
      ctx.restore();
    } else if (b.text) {
      drawTextBox(ctx, b.text, x, y, w, h, b.align, b.color, b.role === "headline");
    }
  }
  return c.toDataURL("image/png");
}

export interface ProductGeometry {
  contour: { x: number; y: number }[]; // in cut-out pixel coordinates
  bbox: Box;                            // tight bbox of opaque pixels
  centroid: { x: number; y: number };
  area: number;                         // opaque pixel count
}

/** tool_2 extract (P5.1): r3 + r4 → r29 product geometry. */
export async function extractGeometry(cutout: ProductCutout, mask: ProductMask): Promise<ProductGeometry> {
  const contour = mask.polygon.map((p) => ({ x: p.x * cutout.srcW - cutout.offsetX, y: p.y * cutout.srcH - cutout.offsetY }));
  const img = await loadImage(cutout.url);
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let minX = c.width, minY = c.height, maxX = 0, maxY = 0, sx = 0, sy = 0, n = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (data[(y * c.width + x) * 4 + 3] > 32) {
      n++; sx += x; sy += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (!n) return { contour, bbox: { x: 0, y: 0, w: c.width, h: c.height }, centroid: { x: c.width / 2, y: c.height / 2 }, area: 0 };
  return { contour, bbox: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }, centroid: { x: sx / n, y: sy / n }, area: n };
}

/** tool_2 translate (P5.3): r29 + r30 → r31 crop image (scaled up to at least 600 px). */
export async function renderCrop(cutout: ProductCutout, crop: Box): Promise<string> {
  const img = await loadImage(cutout.url);
  const scale = Math.max(1, 600 / Math.max(crop.w, crop.h));
  const c = document.createElement("canvas");
  c.width = Math.round(crop.w * scale); c.height = Math.round(crop.h * scale);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

export function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
}
