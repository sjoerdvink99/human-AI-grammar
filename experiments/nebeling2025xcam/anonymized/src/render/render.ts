// tool_1 translate steps: record/spatial → visual.
//   translateView      r1 + r2   → r4   (P1–P7)
//   translateBookmark  r1 + r14  → r20  (P8, P9)
//   translateContours  r24       → r25  (P11)
//   translateOverlay   r1 + r26 + r28 → r29 (P12)

import type { Bookmark, Colormap, ContourSet, Rect, Registration, Terrain, ViewSpec } from '../design/types';

type RGB = [number, number, number];

const STOPS: Record<Colormap, [number, RGB][]> = {
  terrain: [
    [0, [38, 84, 140]],
    [0.07, [86, 150, 196]],
    [0.075, [196, 210, 150]],
    [0.25, [120, 170, 90]],
    [0.5, [190, 180, 110]],
    [0.75, [150, 110, 80]],
    [0.92, [200, 195, 190]],
    [1, [255, 255, 255]],
  ],
  viridis: [
    [0, [68, 1, 84]],
    [0.25, [59, 82, 139]],
    [0.5, [33, 145, 140]],
    [0.75, [94, 201, 98]],
    [1, [253, 231, 37]],
  ],
  grayscale: [
    [0, [20, 20, 20]],
    [1, [245, 245, 245]],
  ],
  bathymetry: [
    [0, [8, 29, 88]],
    [0.3, [34, 94, 168]],
    [0.6, [65, 182, 196]],
    [1, [237, 248, 177]],
  ],
};

export function colorAt(cm: Colormap, t: number): RGB {
  const s = STOPS[cm];
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < s.length; i++) {
    if (t <= s[i][0]) {
      const [t0, c0] = s[i - 1];
      const [t1, c1] = s[i];
      const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
    }
  }
  return s[s.length - 1][1];
}

export function drawLegend(cm: Colormap) {
  return (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    for (let i = 0; i <= 20; i++) {
      const c = colorAt(cm, i / 20);
      g.addColorStop(i / 20, `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`);
    }
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#333';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = '#222';
  };
}

// Cache of terrain-resolution base images keyed by colouring parameters.
const baseCache = new Map<string, HTMLCanvasElement>();

function baseImage(t: Terrain, cm: Colormap, hillshade: boolean, exaggeration: number): HTMLCanvasElement {
  const key = `${cm}|${hillshade}|${exaggeration}|${t.width}x${t.height}`;
  const hit = baseCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = t.width;
  c.height = t.height;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(t.width, t.height);
  const range = t.maxElev - t.minElev;
  const E = (x: number, y: number) => t.elevation[Math.max(0, Math.min(t.height - 1, y)) * t.width + Math.max(0, Math.min(t.width - 1, x))];
  // light from the north-west, 45° altitude
  const L = [-1 / Math.sqrt(3), -1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  for (let y = 0; y < t.height; y++) {
    for (let x = 0; x < t.width; x++) {
      const e = E(x, y);
      const col = colorAt(cm, (e - t.minElev) / range);
      let shade = 1;
      if (hillshade) {
        const dzdx = ((E(x + 1, y) - E(x - 1, y)) / (2 * t.cellSize)) * exaggeration;
        const dzdy = ((E(x, y + 1) - E(x, y - 1)) / (2 * t.cellSize)) * exaggeration;
        const n = [-dzdx, -dzdy, 1];
        const len = Math.hypot(n[0], n[1], n[2]);
        const dot = (n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / len;
        shade = 0.45 + 0.75 * Math.max(0, dot);
      }
      const i = (y * t.width + x) * 4;
      img.data[i] = col[0] * shade;
      img.data[i + 1] = col[1] * shade;
      img.data[i + 2] = col[2] * shade;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  baseCache.set(key, c);
  return c;
}

const maskCache = new WeakMap<Uint8Array, HTMLCanvasElement>();
function maskImage(t: Terrain, mask: Uint8Array): HTMLCanvasElement {
  const hit = maskCache.get(mask);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = t.width;
  c.height = t.height;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(t.width, t.height);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    img.data[i * 4] = 255;
    img.data[i * 4 + 1] = 120;
    img.data[i * 4 + 2] = 0;
    img.data[i * 4 + 3] = 110;
  }
  ctx.putImageData(img, 0, 0);
  maskCache.set(mask, c);
  return c;
}

/** Camera: terrain coords ↔ canvas pixels for a given view. */
export interface Camera {
  scale: number;
  toScreen(x: number, y: number): [number, number];
  toTerrain(px: number, py: number): [number, number];
}

export function camera(t: Terrain, v: { cx: number; cy: number; zoom: number }, cw: number, ch: number): Camera {
  const scale = Math.min(cw / t.width, ch / t.height) * v.zoom;
  return {
    scale,
    toScreen: (x, y) => [(x - v.cx) * scale + cw / 2, (y - v.cy) * scale + ch / 2],
    toTerrain: (px, py) => [(px - cw / 2) / scale + v.cx, (py - ch / 2) / scale + v.cy],
  };
}

function drawContours(ctx: CanvasRenderingContext2D, cam: Camera, cs: ContourSet, color: string, majorEvery: number) {
  ctx.lineWidth = 1;
  for (const pass of [0, 1]) {
    ctx.beginPath();
    for (const s of cs.segments) {
      const major = Math.round(s.level) % majorEvery === 0;
      if ((pass === 1) !== major) continue;
      const [a, b] = cam.toScreen(s.x0, s.y0);
      const [c, d] = cam.toScreen(s.x1, s.y1);
      ctx.moveTo(a, b);
      ctx.lineTo(c, d);
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = pass === 1 ? 0.85 : 0.4;
    ctx.lineWidth = pass === 1 ? 1.3 : 0.8;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawRect(ctx: CanvasRenderingContext2D, cam: Camera, r: Rect, stroke: string, dash: number[] = []) {
  const [x0, y0] = cam.toScreen(r.x0, r.y0);
  const [x1, y1] = cam.toScreen(r.x1, r.y1);
  ctx.save();
  ctx.setLineDash(dash);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

export interface ViewExtras {
  contours?: ContourSet | null;
  overlay?: { image: CanvasImageSource; registration: Registration } | null;
}

/** [tool_1 translate] r1 + r2 → r4 */
export function translateView(canvas: HTMLCanvasElement, t: Terrain, spec: ViewSpec, extras: ViewExtras = {}): Camera {
  const ctx = canvas.getContext('2d')!;
  const cw = canvas.width;
  const ch = canvas.height;
  const cam = camera(t, spec, cw, ch);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#1b1f24';
  ctx.fillRect(0, 0, cw, ch);
  const base = baseImage(t, spec.colormap, spec.hillshade, spec.exaggeration);
  const [ox, oy] = cam.toScreen(0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(base, ox, oy, t.width * cam.scale, t.height * cam.scale);

  if (extras.overlay) {
    const r = extras.overlay.registration;
    ctx.save();
    ctx.globalAlpha = r.opacity;
    // screen = S·(A·img) where S: terrain→screen (uniform scale + translate)
    ctx.setTransform(r.a * cam.scale, r.d * cam.scale, r.b * cam.scale, r.e * cam.scale, ox + r.c * cam.scale, oy + r.f * cam.scale);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(extras.overlay.image, 0, 0);
    ctx.restore();
  }

  if (spec.contours && extras.contours) drawContours(ctx, cam, extras.contours, '#3b2a1a', 1000);

  if (spec.highlight) {
    if (spec.highlight.mask) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(maskImage(t, spec.highlight.mask), ox, oy, t.width * cam.scale, t.height * cam.scale);
    }
    drawRect(ctx, cam, spec.highlight.bbox, '#ff8a00', [6, 4]);
    const [lx, ly] = cam.toScreen(spec.highlight.bbox.x0, spec.highlight.bbox.y0);
    label(ctx, spec.highlight.label, lx, ly - 6, '#ff8a00');
  }

  if (spec.showSites) {
    for (const s of t.sites) {
      const [x, y] = cam.toScreen(s.x + 0.5, s.y + 0.5);
      if (x < -20 || y < -20 || x > cw + 20 || y > ch + 20) continue;
      const focus = s.id === spec.focusSiteId;
      ctx.beginPath();
      ctx.arc(x, y, focus ? 7 : 4, 0, Math.PI * 2);
      ctx.fillStyle = focus ? '#ff3b30' : '#fff';
      ctx.fill();
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      label(ctx, s.name, x + 8, y - 6, focus ? '#ff3b30' : '#fff');
    }
  }
  return cam;
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** [tool_1 translate] r1 + r14 (selected via r18/r19) → r20 */
export function translateBookmark(canvas: HTMLCanvasElement, t: Terrain, b: Bookmark, style: ViewSpec): void {
  translateView(canvas, t, { ...style, cx: b.cx, cy: b.cy, zoom: b.zoom, highlight: null, focusSiteId: null, origin: `bookmark ${b.id}` });
  const ctx = canvas.getContext('2d')!;
  label(ctx, b.name, 8, canvas.height - 10, '#fff');
}

/** [tool_1 translate] r24 → r25 */
export function translateContours(canvas: HTMLCanvasElement, t: Terrain, cs: ContourSet, view?: { cx: number; cy: number; zoom: number }): void {
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fbfaf6';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const cam = camera(t, { cx: t.width / 2, cy: t.height / 2, zoom: 1 }, canvas.width, canvas.height);
  const interval = cs.levels.length > 1 ? cs.levels[1] - cs.levels[0] : 100;
  const majorEvery = interval * 5;
  drawContours(ctx, cam, cs, '#7a4a20', majorEvery);
  // sea level line in blue
  ctx.beginPath();
  for (const s of cs.segments) {
    if (Math.abs(s.level) > 1e-6) continue;
    const [a, b] = cam.toScreen(s.x0, s.y0);
    const [c, d] = cam.toScreen(s.x1, s.y1);
    ctx.moveTo(a, b);
    ctx.lineTo(c, d);
  }
  ctx.strokeStyle = '#1f6fd1';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (view) {
    // Show where the main view currently is (shared r1 context).
    const hw = t.width / view.zoom / 2;
    const hh = t.height / view.zoom / 2;
    drawRect(ctx, cam, { x0: view.cx - hw, y0: view.cy - hh, x1: view.cx + hw, y1: view.cy + hh }, '#d12f1f');
  }
}

/** [tool_1 translate] r1 + r26 + r28 → r29 */
export function translateOverlay(canvas: HTMLCanvasElement, t: Terrain, style: ViewSpec, image: CanvasImageSource, reg: Registration | null): Camera {
  const spec: ViewSpec = { ...style, cx: t.width / 2, cy: t.height / 2, zoom: 1, highlight: null, focusSiteId: null, origin: 'P12 overlay' };
  return translateView(canvas, t, spec, { overlay: reg ? { image, registration: reg } : null });
}

/** Sample r26: a "scanned map" of the same terrain, rotated/scaled so registration is needed. */
export function makeSampleOverlay(t: Terrain): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 420;
  c.height = 340;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f3ead2';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(0.22);
  ctx.scale(1.25, 1.25);
  ctx.translate(-t.width / 2, -t.height / 2);
  // contour drawing as an old paper map
  const g = baseImage(t, 'grayscale', true, 3);
  ctx.globalAlpha = 0.35;
  ctx.drawImage(g, 0, 0);
  ctx.globalAlpha = 1;
  for (const s of t.sites) {
    ctx.fillStyle = '#8b1e1e';
    ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    ctx.font = 'italic 7px Georgia, serif';
    ctx.fillText(s.name, s.x + 3, s.y - 2);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = '#6b5a3a';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, c.width - 4, c.height - 4);
  ctx.fillStyle = '#6b5a3a';
  ctx.font = 'italic 14px Georgia, serif';
  ctx.fillText('Survey sheet, 1911', 12, c.height - 12);
  return c;
}
