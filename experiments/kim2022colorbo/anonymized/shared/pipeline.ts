// Deterministic tool steps (tool_1 translate, tool_2 modify/extract/compose/select/decompose).
// Pure functions over plain typed arrays so they run in the browser, in tests and in scripts.
import {
  Box,
  CLASSES,
  Component,
  ComponentClass,
  Element,
  FeatureVector,
  Mask,
  MatchScores,
  Raster,
  SelectedMatch,
  Source,
  Tile,
  TypeSelection,
  RegionSelection,
} from './types.js';

const MIN_COMPONENT_AREA = 15;

// ---------------------------------------------------------------- process 2, [tool_1 translate]
/** r3 (drawing layer) + r4 (photo layer) + r5 (source) -> r6 composite raster on white. */
export function translateSource(drawing: Raster, photo: Raster | null, source: Source): Raster {
  const { width, height } = drawing;
  const out = new Uint8ClampedArray(width * height * 4).fill(255);
  if ((source === 'photo' || source === 'both') && photo) {
    for (let i = 0; i < out.length; i += 4) {
      const a = photo.data[i + 3] / 255;
      for (let c = 0; c < 3; c++) out[i + c] = photo.data[i + c] * a + 255 * (1 - a);
    }
  }
  if (source === 'drawing' || source === 'both') {
    for (let i = 0; i < out.length; i += 4) {
      const a = drawing.data[i + 3] / 255;
      if (a === 0) continue;
      for (let c = 0; c < 3; c++) out[i + c] = drawing.data[i + c] * a + out[i + c] * (1 - a);
    }
  }
  return { width, height, data: out };
}

// ---------------------------------------------------------------- process 2, [tool_2 modify] (r6 -> r7)
export function otsuThreshold(gray: Uint8Array): number {
  const hist = new Array(256).fill(0);
  for (const g of gray) hist[g]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/** r6 -> r7: grayscale, Otsu threshold (ink = dark), 1px dilation to close stroke gaps. */
export function binarize(raster: Raster, dilate = 1): Mask {
  const { width, height, data } = raster;
  const gray = new Uint8Array(width * height);
  for (let p = 0; p < gray.length; p++) {
    const i = p * 4;
    gray[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  // Never treat light paper as ink: cap the threshold.
  const t = Math.min(otsuThreshold(gray), 180);
  let mask = new Uint8Array(width * height);
  for (let p = 0; p < gray.length; p++) mask[p] = gray[p] <= t ? 1 : 0;
  for (let k = 0; k < dilate; k++) {
    const next = new Uint8Array(mask);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (mask[y * width + x]) continue;
        if (
          (x > 0 && mask[y * width + x - 1]) ||
          (x < width - 1 && mask[y * width + x + 1]) ||
          (y > 0 && mask[(y - 1) * width + x]) ||
          (y < height - 1 && mask[(y + 1) * width + x])
        )
          next[y * width + x] = 1;
      }
    mask = next;
  }
  return { width, height, data: mask };
}

// ---------------------------------------------------------------- process 2, [tool_2 extract] (r7 -> r8*, r9*)
export function contains(outer: Box, inner: Box, tol = 2): boolean {
  return (
    inner.x >= outer.x - tol &&
    inner.y >= outer.y - tol &&
    inner.x + inner.w <= outer.x + outer.w + tol &&
    inner.y + inner.h <= outer.y + outer.h + tol
  );
}

function countHoles(labels: Int32Array, width: number, id: number, box: Box): number {
  const { x: bx, y: by, w, h } = box;
  // local background map: 1 = not this component
  const bg = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) bg[y * w + x] = labels[(by + y) * width + bx + x] === id ? 0 : 1;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const fill = (start: number): number => {
    let size = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % w;
      const y = (p - x) / w;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nb) if (q >= 0 && bg[q] && !seen[q]) {
        seen[q] = 1;
        stack.push(q);
      }
    }
    return size;
  };
  for (let x = 0; x < w; x++) {
    if (bg[x] && !seen[x]) fill(x);
    const b = (h - 1) * w + x;
    if (bg[b] && !seen[b]) fill(b);
  }
  for (let y = 0; y < h; y++) {
    const l = y * w;
    const r = y * w + w - 1;
    if (bg[l] && !seen[l]) fill(l);
    if (bg[r] && !seen[r]) fill(r);
  }
  let holes = 0;
  for (let p = 0; p < w * h; p++) if (bg[p] && !seen[p] && fill(p) >= 6) holes++;
  return holes;
}

export interface Extraction {
  components: Component[]; // r8*
  features: FeatureVector[]; // r9*, aligned with components
}

/** r7 -> r8* (component boxes) + r9* (per-component features). 8-connected labelling. */
export function extractComponents(mask: Mask): Extraction {
  const { width, height, data } = mask;
  const labels = new Int32Array(width * height).fill(-1);
  const raw: { box: Box; area: number; id: number }[] = [];
  const stack: number[] = [];
  let next = 0;
  for (let start = 0; start < data.length; start++) {
    if (!data[start] || labels[start] !== -1) continue;
    const id = next++;
    let minX = width, minY = height, maxX = 0, maxY = 0, area = 0;
    labels[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % width;
      const y = (p - x) / width;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (data[q] && labels[q] === -1) {
            labels[q] = id;
            stack.push(q);
          }
        }
    }
    raw.push({ id, area, box: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } });
  }
  const kept = raw.filter((c) => c.area >= MIN_COMPONENT_AREA);
  const components: Component[] = kept.map((c, i) => ({
    id: i,
    box: c.box,
    area: c.area,
    holes: countHoles(labels, width, c.id, c.box),
  }));
  const features = components.map((c) => {
    const children = components.filter((o) => o !== c && o.area < c.area && contains(c.box, o.box)).length;
    return [
      Math.log2(c.box.w / c.box.h),
      c.area / (c.box.w * c.box.h),
      Math.min(c.holes, 6),
      Math.min(children, 10),
      c.box.w / width,
      c.box.h / height,
    ];
  });
  return { components, features };
}

// ---------------------------------------------------------------- process 2, [tool_2 compose] (r8* -> r10*)
function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/**
 * r8* -> r10*: components contained in a larger component join its element; open strokes
 * (no holes) that sit next to each other on a line are merged (e.g. the words of a text line).
 */
export function composeElements(components: Component[], imageWidth: number): Element[] {
  const byArea = [...components].sort((a, b) => b.area - a.area);
  const parent = new Map<number, number>(); // component id -> top-level container id
  const tops: Component[] = [];
  for (const c of byArea) {
    const container = tops.find((t) => t.holes > 0 && contains(t.box, c.box));
    if (container) parent.set(c.id, container.id);
    else tops.push(c);
  }
  // union-find over open strokes that are horizontally adjacent
  const uf = new Map<number, number>(tops.map((t) => [t.id, t.id]));
  const find = (i: number): number => {
    while (uf.get(i) !== i) i = uf.get(i)!;
    return i;
  };
  const gapLimit = imageWidth * 0.04;
  for (let i = 0; i < tops.length; i++)
    for (let j = i + 1; j < tops.length; j++) {
      const a = tops[i];
      const b = tops[j];
      if (a.holes > 0 || b.holes > 0) continue;
      const gap = Math.max(a.box.x, b.box.x) - Math.min(a.box.x + a.box.w, b.box.x + b.box.w);
      const overlap =
        Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y);
      if (gap < gapLimit && overlap > 0.4 * Math.min(a.box.h, b.box.h)) uf.set(find(a.id), find(b.id));
    }
  const groups = new Map<number, number[]>();
  for (const t of tops) {
    const root = find(t.id);
    groups.set(root, [...(groups.get(root) ?? []), t.id]);
  }
  for (const [child, top] of parent) {
    const root = find(top);
    groups.get(root)!.push(child);
  }
  const byId = new Map(components.map((c) => [c.id, c]));
  const elements: Element[] = [];
  for (const members of groups.values()) {
    const box = members.map((m) => byId.get(m)!.box).reduce(union);
    elements.push({ id: 0, box, memberIds: members.sort((a, b) => a - b) });
  }
  elements.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  elements.forEach((e, i) => (e.id = i));
  return elements;
}

/**
 * Element-level feature vector aggregated from the r9 features of its r8 members.
 * Used both to build the r1 training table and the [model match] prompt, so they agree.
 */
export function elementFeatures(
  element: Element,
  components: Component[],
  imageWidth: number,
  imageHeight: number,
): FeatureVector {
  const members = element.memberIds.map((id) => components.find((c) => c.id === id)!);
  const ink = members.reduce((s, m) => s + m.area, 0);
  const largest = members.reduce((a, b) => (b.area > a.area ? b : a));
  const { w, h } = element.box;
  return [
    Math.log2(w / h),
    ink / (w * h),
    Math.min(largest.holes, 6),
    Math.min(members.length - 1, 10),
    w / imageWidth,
    h / imageHeight,
  ].map((v) => Math.round(v * 1000) / 1000);
}

// ---------------------------------------------------------------- process 2, [tool_2 select] (r11* -> r12*)
export const MIN_CONFIDENCE = 0.3;

export function selectMatches(scores: MatchScores[], minConfidence = MIN_CONFIDENCE): SelectedMatch[] {
  const out: SelectedMatch[] = [];
  for (const s of scores) {
    let best: ComponentClass = CLASSES[0];
    for (const c of CLASSES) if ((s.scores[c] ?? 0) > (s.scores[best] ?? 0)) best = c;
    const confidence = s.scores[best] ?? 0;
    if (confidence >= minConfidence) out.push({ elementId: s.elementId, cls: best, confidence });
  }
  return out;
}

// ---------------------------------------------------------------- process 2, [tool_2 modify] (r10* + r12* -> r13*)
export function cropMask(mask: Mask, box: Box): Mask {
  const data = new Uint8Array(box.w * box.h);
  for (let y = 0; y < box.h; y++)
    for (let x = 0; x < box.w; x++) data[y * box.w + x] = mask.data[(box.y + y) * mask.width + box.x + x];
  return { width: box.w, height: box.h, data };
}

export function renderTiles(elements: Element[], matches: SelectedMatch[], mask: Mask): Tile[] {
  const tiles: Tile[] = [];
  for (const m of matches) {
    const el = elements.find((e) => e.id === m.elementId);
    if (!el) continue;
    tiles.push({
      id: `e${el.id}`,
      elementId: el.id,
      cls: m.cls,
      confidence: m.confidence,
      box: el.box,
      crop: cropMask(mask, el.box),
    });
  }
  return tiles;
}

// ---------------------------------------------------------------- process 3, [tool_2 select] (r13* + r15 -> r16)
export function selectReplacement(tiles: Tile[], selection: TypeSelection): Tile {
  const tile = tiles.find((t) => t.id === selection.tileId);
  if (!tile) throw new Error(`No tile ${selection.tileId}`);
  return { ...tile, cls: selection.cls, confidence: 1 };
}

// ---------------------------------------------------------------- process 4, [tool_2 decompose] (r13* + r17 -> r18*)
function projectionSplit(mask: Mask, vertical: boolean, minGap = 3): Box[] {
  const len = vertical ? mask.width : mask.height;
  const other = vertical ? mask.height : mask.width;
  const profile = new Array(len).fill(0);
  for (let i = 0; i < len; i++)
    for (let j = 0; j < other; j++)
      profile[i] += vertical ? mask.data[j * mask.width + i] : mask.data[i * mask.width + j];
  const runs: [number, number][] = [];
  let start = -1;
  let gap = 0;
  for (let i = 0; i <= len; i++) {
    const ink = i < len && profile[i] > 0;
    if (ink) {
      if (start < 0) start = i;
      else if (gap >= minGap) {
        runs.push([start, i - gap]);
        start = i;
      }
      gap = 0;
    } else if (start >= 0) gap++;
  }
  if (start >= 0) runs.push([start, len - gap]);
  return runs.map(([a, b]) =>
    vertical ? { x: a, y: 0, w: b - a, h: mask.height } : { x: 0, y: a, w: mask.width, h: b - a },
  );
}

/** r13* + r17 -> r18*: split the selected region of a tile into its separate parts. */
export function decomposeElement(tiles: Tile[], selection: RegionSelection): Tile[] {
  const tile = tiles.find((t) => t.id === selection.tileId);
  if (!tile) throw new Error(`No tile ${selection.tileId}`);
  // region relative to the tile crop, clamped
  const rx = Math.max(0, selection.box.x - tile.box.x);
  const ry = Math.max(0, selection.box.y - tile.box.y);
  const rw = Math.min(tile.box.w - rx, selection.box.w);
  const rh = Math.min(tile.box.h - ry, selection.box.h);
  if (rw < 2 || rh < 2) return [];
  const region = cropMask(tile.crop, { x: rx, y: ry, w: rw, h: rh });
  const { components } = extractComponents(region);
  let boxes = components
    .filter((c) => !components.some((o) => o !== c && o.area > c.area && contains(o.box, c.box)))
    .map((c) => c.box);
  if (boxes.length < 2) {
    const along = rw >= rh;
    boxes = projectionSplit(region, along);
    if (boxes.length < 2) boxes = projectionSplit(region, !along);
  }
  boxes.sort((a, b) => a.y - b.y || a.x - b.x);
  return boxes.map((b, i) => {
    const local: Box = { x: rx + b.x, y: ry + b.y, w: b.w, h: b.h };
    return {
      id: `${tile.id}.${i}`,
      elementId: tile.elementId,
      cls: tile.cls,
      confidence: tile.confidence,
      box: { x: tile.box.x + local.x, y: tile.box.y + local.y, w: local.w, h: local.h },
      crop: cropMask(tile.crop, local),
    };
  });
}

/** r19 — the parts that replace one tile. */
export interface SplitResult {
  replaces: string;
  parts: Tile[];
}

// ---------------------------------------------------------------- process 4, [tool_2 select] (r18* -> r19)
export function selectParts(parts: Tile[], replaces: string): SplitResult {
  if (parts.length === 0) return { replaces, parts: [] };
  const maxArea = Math.max(...parts.map((p) => p.crop.data.reduce((s, v) => s + v, 0)));
  const kept = parts.filter((p) => {
    const ink = p.crop.data.reduce((s, v) => s + v, 0);
    return ink >= Math.max(MIN_COMPONENT_AREA * 2, maxArea * 0.15) && p.box.w >= 4 && p.box.h >= 4;
  });
  return { replaces, parts: kept };
}
