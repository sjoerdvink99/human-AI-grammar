// tool_3 extract, tool_1 translate (heat-maps), tool_1 extract / tool_4 match / tool_1 translate of process 6.
// Attention maps come from the data-k tags the generator puts on every SVG element: the map of keyword i
// is the rasterised coverage of the elements that depict i.

export const GRID = 32;
const SIZE = 512;

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not render SVG'));
    img.src = src;
  });
}

/** SVG where only the elements depicting keyword `k` are visible. */
export function isolateKeyword(svg: string, k: number): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  root.setAttribute('visibility', 'hidden');
  for (const el of Array.from(root.querySelectorAll('[data-k]'))) {
    const ks = (el.getAttribute('data-k') ?? '').split(/[ ,]+/).filter(Boolean).map(Number);
    el.setAttribute('visibility', ks.includes(k) ? 'visible' : 'hidden');
    (el as SVGElement).style?.removeProperty?.('visibility');
  }
  return new XMLSerializer().serializeToString(doc);
}

/** Pure part of tool_3: alpha channel of a GRID×GRID RGBA buffer -> coverage map in [0,1]. */
export function coverageFromRgba(rgba: Uint8ClampedArray): number[] {
  const out = new Array<number>(GRID * GRID);
  for (let i = 0; i < GRID * GRID; i++) out[i] = rgba[i * 4 + 3] / 255;
  return out;
}

export function mean(map: number[]): number {
  return map.reduce((a, b) => a + b, 0) / (map.length || 1);
}

/** r6: share of keywords that are visibly present (coverage ≥ 1% of the image). */
export function alignmentScore(maps: number[][]): number {
  if (!maps.length) return 0;
  return maps.filter((m) => mean(m) >= 0.01).length / maps.length;
}

/** tool_3 extract: r3 (+ keyword count from r2) -> r5* maps + r6 alignment. */
export async function extractAttention(svg: string, keywordCount: number): Promise<{ maps: number[][]; alignment: number }> {
  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const maps: number[][] = [];
  for (let k = 0; k < keywordCount; k++) {
    ctx.clearRect(0, 0, GRID, GRID);
    try {
      const img = await loadImage(svgDataUrl(isolateKeyword(svg, k)));
      ctx.drawImage(img, 0, 0, GRID, GRID);
      maps.push(coverageFromRgba(ctx.getImageData(0, 0, GRID, GRID).data));
    } catch {
      maps.push(new Array(GRID * GRID).fill(0));
    }
  }
  return { maps, alignment: alignmentScore(maps) };
}

/** Colour ramp (dark purple -> orange -> yellow) for heat-maps. */
export function heatColor(t: number): [number, number, number] {
  const stops: [number, [number, number, number]][] = [
    [0, [20, 11, 52]], [0.35, [120, 28, 109]], [0.65, [237, 105, 37]], [1, [252, 255, 164]],
  ];
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i];
    const [t0, c0] = stops[i - 1];
    if (x <= t1) {
      const f = (x - t0) / (t1 - t0);
      return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * f)) as [number, number, number];
    }
  }
  return stops[stops.length - 1][1];
}

function mapToCanvas(map: number[], alphaScale: number | null): HTMLCanvasElement {
  const small = document.createElement('canvas');
  small.width = GRID;
  small.height = GRID;
  const ctx = small.getContext('2d')!;
  const img = ctx.createImageData(GRID, GRID);
  const max = Math.max(...map, 1e-6);
  map.forEach((v, i) => {
    const t = v / max;
    const [r, g, b] = heatColor(t);
    img.data.set([r, g, b, alphaScale === null ? 255 : Math.round(255 * alphaScale * t)], i * 4);
  });
  ctx.putImageData(img, 0, 0);
  return small;
}

/** tool_1 translate: r5* -> r7 (one heat-map image per keyword). */
export function renderHeatmaps(maps: number[][], size = 96): string[] {
  return maps.map((m) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(mapToCanvas(m, null), 0, 0, size, size);
    return c.toDataURL('image/png');
  });
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** tool_4 match: r30 against the other maps of r5* -> r31* (keywords whose regions overlap the selection). */
export function matchOverlapping(maps: number[][], selected: number, threshold = 0.3): { index: number; score: number }[] {
  return maps
    .map((m, index) => ({ index, score: cosine(maps[selected], m) }))
    .filter((x) => x.index !== selected && x.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

const OUTLINE_COLORS = ['#22d3ee', '#a3e635', '#f472b6', '#facc15', '#60a5fa'];
export const outlineColor = (i: number) => OUTLINE_COLORS[i % OUTLINE_COLORS.length];

/**
 * tool_1 translate (process 6): r3 + r30 + r31* -> r32, the image with the selected keyword's map
 * overlaid and the overlapping keywords' regions outlined.
 */
export async function renderOverlay(svg: string, map: number[], overlapping: number[][]): Promise<string> {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const ctx = c.getContext('2d')!;
  const img = await loadImage(svgDataUrl(svg));
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mapToCanvas(map, 0.85), 0, 0, SIZE, SIZE);
  const cell = SIZE / GRID;
  overlapping.forEach((m, j) => {
    const max = Math.max(...m, 1e-6);
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID && y < GRID && m[y * GRID + x] / max >= 0.5;
    ctx.strokeStyle = outlineColor(j);
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (!on(x, y)) continue;
        const px = x * cell;
        const py = y * cell;
        if (!on(x, y - 1)) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
        if (!on(x, y + 1)) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
        if (!on(x - 1, y)) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
        if (!on(x + 1, y)) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
      }
    }
    ctx.stroke();
  });
  return c.toDataURL('image/png');
}
