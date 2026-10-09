// Small pure-JS raster helpers (pngjs).
import { PNG } from "pngjs";

export interface Raster {
  width: number;
  height: number;
  data: Buffer; // RGBA
}

export function decodePng(b64OrBuf: string | Buffer): Raster {
  const buf = typeof b64OrBuf === "string" ? Buffer.from(b64OrBuf, "base64") : b64OrBuf;
  const png = PNG.sync.read(buf);
  return { width: png.width, height: png.height, data: png.data };
}

export function encodePng(r: Raster): Buffer {
  const png = new PNG({ width: r.width, height: r.height });
  r.data.copy(png.data);
  return PNG.sync.write(png);
}

export function crop(r: Raster, x0: number, y0: number, x1: number, y1: number, keep?: (x: number, y: number) => boolean): Raster {
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(r.width, Math.ceil(x1));
  y1 = Math.min(r.height, Math.ceil(y1));
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const si = ((y + y0) * r.width + (x + x0)) * 4;
      const di = (y * w + x) * 4;
      if (keep && !keep(x + x0, y + y0)) {
        data[di] = data[di + 1] = data[di + 2] = 128;
        data[di + 3] = 255;
      } else r.data.copy(data, di, si, si + 4);
    }
  return { width: w, height: h, data };
}

/** nearest-neighbour upscale so tiny crops are legible to a vision model */
export function upscale(r: Raster, minSide = 128): Raster {
  const f = Math.max(1, Math.ceil(minSide / Math.min(r.width, r.height)));
  if (f === 1) return r;
  const w = r.width * f;
  const h = r.height * f;
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) r.data.copy(data, (y * w + x) * 4, (((y / f) | 0) * r.width + ((x / f) | 0)) * 4, (((y / f) | 0) * r.width + ((x / f) | 0)) * 4 + 4);
  return { width: w, height: h, data };
}

export function sideBySide(a: Raster, b: Raster): Raster {
  const h = Math.max(a.height, b.height);
  const w = a.width + b.width + 8;
  const data = Buffer.alloc(w * h * 4, 255);
  const blit = (r: Raster, ox: number) => {
    for (let y = 0; y < r.height; y++) r.data.copy(data, (y * w + ox) * 4, y * r.width * 4, (y + 1) * r.width * 4);
  };
  blit(a, 0);
  blit(b, a.width + 8);
  return { width: w, height: h, data };
}

/** point-in-polygon (even-odd) in pixel coordinates */
export function pointInPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function rasterizePolygon(poly01: [number, number][], width: number, height: number): Uint8Array {
  const poly = poly01.map(([x, y]) => [x * width, y * height] as [number, number]);
  const m = new Uint8Array(width * height);
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (const [x, y] of poly) {
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  for (let y = Math.max(0, Math.floor(minY)); y < Math.min(height, Math.ceil(maxY)); y++)
    for (let x = Math.max(0, Math.floor(minX)); x < Math.min(width, Math.ceil(maxX)); x++)
      if (pointInPolygon(x + 0.5, y + 0.5, poly)) m[y * width + x] = 1;
  return m;
}

export function polygonArea(p: [number, number][]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return Math.abs(a / 2);
}

export function decodeDepth(b64: string): Float32Array {
  const buf = Buffer.from(b64, "base64");
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}
export function encodeDepth(d: Float32Array): string {
  return Buffer.from(d.buffer, d.byteOffset, d.byteLength).toString("base64");
}
