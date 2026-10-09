// [tool translate] — the image preprocessing pipeline.
// Builds edge_condition, color_condition and mask (process 1) and their subtract_* variants (process 3).
import { renderStrokes, boxBlur, encodePng } from './raster.js';

const STROKE_TYPES = new Set(['add', 'subtract', 'color']);
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Validate brush_strokes / subtract_strokes from the client. */
export function normalizeStrokes(strokes, width, height, allowed = STROKE_TYPES) {
  if (!Array.isArray(strokes)) throw new Error('strokes must be an array');
  return strokes
    .filter((s) => s && allowed.has(s.type) && Array.isArray(s.points) && s.points.length)
    .map((s) => ({
      type: s.type,
      color: HEX.test(s.color) ? s.color : '#ffffff',
      width: clamp(Number(s.width) || 12, 1, 200),
      points: s.points
        .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map(([x, y]) => [clamp(x, 0, width), clamp(y, 0, height)]),
    }))
    .filter((s) => s.points.length);
}

/** Validate edit_settings / subtract_settings. */
export function normalizeSettings(s = {}) {
  return {
    strength: clamp(num(s.strength, 0.7), 0, 1),       // stroke influence strength
    maskPadding: clamp(num(s.maskPadding, 12), 0, 80),  // px dilation of strokes into the mask
    feather: clamp(num(s.feather, 6), 0, 40),           // px soft edge when compositing
    edgeThreshold: clamp(num(s.edgeThreshold, 40), 1, 255),
  };
}

/** Process 1: (image, brush_strokes, edit_settings, edges) -> (edge_condition, color_condition, mask). */
export async function buildEditConditions({ image, strokes, settings, edges }) {
  const { width, height } = image;
  const add = strokes.filter((s) => s.type === 'add');
  const sub = strokes.filter((s) => s.type === 'subtract');
  const col = strokes.filter((s) => s.type === 'color');

  const mask = await renderStrokes(strokes, { width, height, extra: settings.maskPadding, fillClosed: true });
  const subRegion = await renderStrokes(sub, { width, height, extra: settings.maskPadding / 2, fillClosed: true });
  const addRegion = await renderStrokes([...add, ...col], { width, height, extra: settings.maskPadding / 2 });
  const addLines = await renderStrokes(add, { width, height, maxWidth: 4 });

  // edge_condition: existing edges, removed under subtract strokes, attenuated under add/colour
  // strokes by strength, with the add strokes drawn as new structure.
  const edgeCond = new Uint8Array(width * height);
  for (let i = 0; i < edgeCond.length; i++) {
    let e = edges[i];
    if (subRegion[i] > 127) e = 0;
    else if (addRegion[i] > 127) e *= 1 - settings.strength;
    edgeCond[i] = Math.max(e, addLines[i] > 127 ? 255 : 0);
  }

  // color_condition: colour layout with the masked region filled from its surroundings,
  // then colour strokes painted on top with opacity = strength.
  const fill = surroundFill(image, mask);
  const colorPaint = await renderStrokes(col, { width, height, paint: (s) => s.color, background: '#000', channels: 3 });
  const colorCover = await renderStrokes(col, { width, height });
  const a = Math.max(0.35, settings.strength);
  for (let i = 0; i < width * height; i++) {
    if (colorCover[i] > 127) for (let c = 0; c < 3; c++) fill[i * 3 + c] = Math.round(fill[i * 3 + c] * (1 - a) + colorPaint[i * 3 + c] * a);
  }

  return pack({ width, height, edgeCond, colorCond: fill, mask });
}

/** Process 3: (image, subtract_strokes, subtract_settings, edges) -> subtract_* conditions. */
export async function buildSubtractConditions({ image, strokes, settings, edges }) {
  const { width, height } = image;
  const mask = await renderStrokes(strokes, { width, height, extra: settings.maskPadding, fillClosed: true });
  const edgeCond = new Uint8Array(width * height);
  for (let i = 0; i < edgeCond.length; i++) edgeCond[i] = mask[i] > 127 ? 0 : edges[i];
  const colorCond = surroundFill(image, mask);
  return pack({ width, height, edgeCond, colorCond, mask });
}

/** Normalised convolution: blur of the unmasked pixels / blur of the unmasked weight.
 *  Outside the mask it returns a softened image; inside, the colours of the surroundings. */
export function surroundFill(image, mask) {
  const { width, height, data } = image;
  const n = width * height;
  const w = new Float32Array(n), v = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    w[i] = mask[i] > 127 ? 0 : 1;
    for (let c = 0; c < 3; c++) v[i * 3 + c] = data[i * 3 + c] * w[i];
  }
  const r = Math.max(4, Math.round(Math.max(width, height) / 40));
  const bw = boxBlur(w, width, height, 1, r);
  const bv = boxBlur(v, width, height, 3, r);
  const out = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) out[i * 3 + c] = bw[i] > 1e-3 ? Math.round(bv[i * 3 + c] / bw[i]) : 128;
  return out;
}

async function pack({ width, height, edgeCond, colorCond, mask }) {
  return {
    width, height,
    raw: { edgeCond, colorCond, mask },
    png: {
      edgeCondition: await encodePng(edgeCond, width, height, 1),
      colorCondition: await encodePng(colorCond, width, height, 3),
      mask: await encodePng(mask, width, height, 1),
    },
  };
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (x, d) => (Number.isFinite(Number(x)) && x !== '' && x != null ? Number(x) : d);
