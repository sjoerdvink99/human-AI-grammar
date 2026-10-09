// Deterministic raster helpers (no model involved).
import { Resvg } from '@resvg/resvg-js';
import { PNG } from 'pngjs';

export const TILE = 512;

export function dataUrlToBuffer(dataUrl: string): { data: Buffer; ext: 'png' | 'jpg' | 'webp' | 'gif' } {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/s.exec(dataUrl);
  if (!m) throw new Error('expected a base64 image data URL (png, jpeg, webp or gif)');
  const ext = m[1] === 'jpeg' || m[1] === 'jpg' ? 'jpg' : (m[1] as 'png' | 'webp' | 'gif');
  return { data: Buffer.from(m[2], 'base64'), ext };
}

export function pngToDataUrl(png: Buffer): string {
  return `data:image/png;base64,${png.toString('base64')}`;
}

/** Strip anything active or external from model-written SVG and force a size. */
export function sanitizeSvg(svg: string, width: number, height: number): string {
  let s = svg.trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('model output is not an SVG document');
  s = s.slice(start, end + 6);
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/(xlink:)?href\s*=\s*"(?!#)[^"]*"/gi, '');
  if (!/xmlns=/.test(s.slice(0, 200))) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(s.slice(0, 400))) s = s.replace('<svg', `<svg viewBox="0 0 ${width} ${height}"`);
  return s;
}

export function svgToPng(svg: string, width: number, height: number, background?: string): Buffer {
  const resvg = new Resvg(sanitizeSvg(svg, width, height), {
    fitTo: { mode: 'width', value: width },
    background,
    font: { loadSystemFonts: true },
  });
  const rendered = resvg.render();
  const png = PNG.sync.read(rendered.asPng());
  if (png.height === height) return PNG.sync.write(png);
  // Different aspect ratio: paste into an exact-size canvas.
  const out = blank(width, height, background ? 255 : 0);
  blit(png, out, 0, 0, 0, 0, Math.min(width, png.width), Math.min(height, png.height));
  return PNG.sync.write(out);
}

export function readPng(buf: Buffer): PNG {
  return PNG.sync.read(buf);
}

export function blank(w: number, h: number, alpha = 255, rgb: [number, number, number] = [255, 255, 255]): PNG {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) {
    p.data[i * 4] = rgb[0];
    p.data[i * 4 + 1] = rgb[1];
    p.data[i * 4 + 2] = rgb[2];
    p.data[i * 4 + 3] = alpha;
  }
  return p;
}

export function blit(src: PNG, dst: PNG, sx: number, sy: number, dx: number, dy: number, w: number, h: number) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((sy + y) * src.width + (sx + x)) * 4;
      const di = ((dy + y) * dst.width + (dx + x)) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = src.data[si + 3];
    }
  }
}

/** Flatten onto white and ensure TILE×TILE size (nearest-neighbour resample if needed). */
export function normalizeTile(buf: Buffer): PNG {
  const src = PNG.sync.read(buf);
  const out = blank(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const sx = Math.floor((x * src.width) / TILE);
      const sy = Math.floor((y * src.height) / TILE);
      const si = (sy * src.width + sx) * 4;
      const a = src.data[si + 3] / 255;
      const di = (y * TILE + x) * 4;
      for (let c = 0; c < 3; c++) out.data[di + c] = Math.round(src.data[si + c] * a + 255 * (1 - a));
      out.data[di + 3] = 255;
    }
  }
  return out;
}

/** Mask value in [0,1] per pixel: painted pixels are white (or opaque) on black/transparent. */
export function maskChannel(p: PNG): Float32Array {
  const m = new Float32Array(p.width * p.height);
  for (let i = 0; i < m.length; i++) {
    const a = p.data[i * 4 + 3] / 255;
    const lum = (p.data[i * 4] + p.data[i * 4 + 1] + p.data[i * 4 + 2]) / (3 * 255);
    m[i] = lum * a;
  }
  return m;
}

/** Separable box blur used to feather mask edges. */
export function feather(m: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r <= 0) return m;
  const tmp = new Float32Array(m.length);
  const out = new Float32Array(m.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < w) {
          s += m[y * w + xx];
          n++;
        }
      }
      tmp[y * w + x] = s / n;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < h) {
          s += tmp[yy * w + x];
          n++;
        }
      }
      out[y * w + x] = s / n;
    }
  }
  return out;
}

export function maskBoundingBox(m: Float32Array, w: number, x0: number, y0: number, cw: number, ch: number) {
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = y0; y < y0 + ch; y++) {
    for (let x = x0; x < x0 + cw; x++) {
      if (m[y * w + x] > 0.5) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}
