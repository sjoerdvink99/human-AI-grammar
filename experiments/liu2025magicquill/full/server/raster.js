// Low-level raster helpers shared by the preprocessing pipeline (tool) and models.
import sharp from 'sharp';

/** Decode a data URL or Buffer into raw RGB. */
export async function decodeRGB(input) {
  const buf = Buffer.isBuffer(input) ? input : dataUrlToBuffer(input);
  const { data, info } = await sharp(buf).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

export function dataUrlToBuffer(url) {
  const m = /^data:image\/[a-z+]+;base64,(.*)$/s.exec(url || '');
  if (!m) throw new Error('expected an image data URL');
  return Buffer.from(m[1], 'base64');
}

export const bufferToDataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`;

/** Encode raw pixels (1 or 3 channels) as PNG. */
export function encodePng(data, width, height, channels) {
  return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels } }).png().toBuffer();
}

const esc = (s) => String(s).replace(/[^#0-9a-zA-Z(),.% -]/g, '');

/**
 * Render strokes to a raw single-channel (0..255) or RGB buffer through SVG.
 * @param strokes   Stroke[]
 * @param opts.width/height     image size
 * @param opts.extra            px added to each stroke width (mask dilation, both sides)
 * @param opts.maxWidth         cap stroke width (thin structural lines)
 * @param opts.fillClosed       fill strokes whose ends meet
 * @param opts.paint            (stroke) => css colour; default white
 * @param opts.background       css colour; default black
 * @param opts.channels         1 or 3
 */
export async function renderStrokes(strokes, { width, height, extra = 0, maxWidth = Infinity, fillClosed = false, paint = () => '#fff', background = '#000', channels = 1, opacity = 1 }) {
  const parts = strokes.map((s) => {
    const pts = s.points;
    if (!pts.length) return '';
    const w = Math.max(1, Math.min(maxWidth, s.width) + 2 * extra);
    const col = esc(paint(s));
    const d = 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L');
    let out = `<path d="${d}${pts.length === 1 ? ' l0.01 0' : ''}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${opacity}"/>`;
    if (fillClosed && isClosed(s)) out = `<path d="${d} Z" fill="${col}" fill-opacity="${opacity}" stroke="none"/>` + out;
    return out;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${esc(background)}"/>${parts.join('')}</svg>`;
  const { data } = await sharp(Buffer.from(svg)).resize(width, height, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (channels === 3) return new Uint8Array(data);
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 3];
  return out;
}

/** A stroke is closed when its ends meet relative to its length. */
export function isClosed(s) {
  const p = s.points;
  if (p.length < 8) return false;
  const [a, b] = [p[0], p[p.length - 1]];
  let len = 0;
  for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < Math.max(s.width * 1.5, len * 0.12);
}

/** Separable box blur over float planes, `passes` times (~Gaussian). */
export function boxBlur(src, width, height, channels, radius, passes = 3) {
  let a = Float32Array.from(src);
  if (radius < 1) return a;
  let b = new Float32Array(a.length);
  const r = Math.round(radius);
  for (let pass = 0; pass < passes; pass++) {
    for (const horizontal of [true, false]) {
      const lines = horizontal ? height : width, len = horizontal ? width : height;
      for (let line = 0; line < lines; line++) {
        for (let c = 0; c < channels; c++) {
          const idx = (k) => ((horizontal ? line * width + k : k * width + line) * channels + c);
          let acc = 0;
          for (let k = -r; k <= r; k++) acc += a[idx(Math.min(len - 1, Math.max(0, k)))];
          for (let k = 0; k < len; k++) {
            b[idx(k)] = acc / (2 * r + 1);
            acc += a[idx(Math.min(len - 1, k + r + 1))] - a[idx(Math.max(0, k - r))];
          }
        }
      }
      [a, b] = [b, a];
    }
  }
  return a;
}

/** Bounding box of non-zero mask pixels, padded and clamped; null if empty. */
export function maskBBox(mask, width, height, pad = 0) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (mask[y * width + x] > 127) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
  return { left, top, width: Math.min(width, x1 + pad + 1) - left, height: Math.min(height, y1 + pad + 1) - top };
}
