// Process logic: each function implements the transformations of one process of the design.
// Model steps call the backend (/api/*); tool steps are deterministic code in src/tools/.
import * as THREE from 'three';
import { post } from './api';
import type { CameraSnapshot, CanvasPlane, GalleryImage, ImageKind, Scene, Vec2 } from './types';
import {
  annotateSvg,
  cropSvg,
  depthRecolor,
  nestSvg,
  newId,
  rasterizeSvg,
  sanitizeSvg,
  subsetSvg,
  wrapSvg,
} from './tools/svgTools';
import {
  coverageSelect,
  convexHull,
  dilate,
  groupConnected,
  kmeans1d,
  maskBBox,
  maskFromAlpha,
  maskToDataUrl,
  matchSegmentsToMasks,
  polygonMask,
  unionMasks,
  type Mask,
} from './tools/masks';
import { cameraFromSnapshot, frontalSnapshot, pathData, projectImageOntoCanvas, strokesToImage } from './tools/projection';

export function makeImage(kind: ImageKind, op: string, svg: string, width: number, height: number, extra: Partial<GalleryImage> = {}): GalleryImage {
  return { id: newId('img'), kind, label: kind, op, svg: sanitizeSvg(svg), width, height, createdAt: Date.now(), ...extra };
}

// ---------------- P3: canvas_render (tool translate) ----------------
export interface Render {
  dataUrl: string;
  width: number;
  height: number;
  camera: CameraSnapshot;
  strokes: string; // stroke geometry as SVG path data in image pixels
}

export function renderCanvas(p: CanvasPlane): Render {
  const aspect = p.width / p.height;
  const width = aspect >= 1 ? 1024 : Math.round(1024 * aspect);
  const height = aspect >= 1 ? Math.round(1024 / aspect) : 1024;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  const polys: Vec2[][] = p.strokes.map((s) => s.points.map(([x, y]) => [(x / p.width + 0.5) * width, (0.5 - y / p.height) * height] as Vec2));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  p.strokes.forEach((s, i) => {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(2, (s.width / p.width) * width);
    ctx.beginPath();
    polys[i].forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  });
  return { dataUrl: c.toDataURL('image/png'), width, height, camera: frontalSnapshot(p), strokes: pathData(polys) };
}

/** Stroke geometry of the given canvases as seen by a camera (for view/overlay renders). */
export function strokesPathFor(scene: Scene, canvasIds: string[] | null, cam: CameraSnapshot, w: number, h: number) {
  const camera = cameraFromSnapshot(cam, w / h);
  const polys = scene.canvases.filter((c) => !canvasIds || canvasIds.includes(c.id)).flatMap((c) => strokesToImage(c, c.strokes, camera, w, h));
  return pathData(polys);
}

// ---------------- generation (model steps) ----------------
export async function generateFromText(prompt: string) {
  const r = await post<{ svg: string }>('/api/generate/text', { prompt, width: 1024, height: 768 });
  return makeImage('text_image', 'model_1 generate', r.svg, 1024, 768, { prompt });
}

export async function generateFromRender(kind: 'sketch_image' | 'view_image', render: Render, prompt: string, sourceCanvasIds?: string[]) {
  const r = await post<{ svg: string }>('/api/generate/sketch', {
    mode: kind === 'view_image' ? 'view' : 'canvas',
    prompt,
    render: render.dataUrl,
    strokes: render.strokes,
    width: render.width,
    height: render.height,
  });
  return makeImage(kind, 'model_2 generate', r.svg, render.width, render.height, { prompt, camera: render.camera, sourceCanvasIds });
}

export async function generateWithReference(overlay: Render, background: Render, prompt: string, overlayCanvasId: string) {
  const r = await post<{ svg: string }>('/api/generate/reference', {
    prompt,
    overlay: overlay.dataUrl,
    background: background.dataUrl,
    strokes: overlay.strokes,
    width: overlay.width,
    height: overlay.height,
  });
  return makeImage('referenced_image', 'model_2 generate', r.svg, overlay.width, overlay.height, {
    prompt,
    camera: overlay.camera,
    sourceCanvasIds: [overlayCanvasId],
  });
}

// ---------------- segmentation (model_3 extract), cached per image ----------------
export interface Segment {
  label: string;
  ids: string[];
  mask: Mask;
}
export interface Segmentation {
  annotated: string;
  segments: Segment[];
}
const segCache = new Map<string, Promise<Segmentation>>();

export function segmentImage(img: GalleryImage): Promise<Segmentation> {
  let p = segCache.get(img.id);
  if (!p) {
    p = (async () => {
      const { svg: annotated, elements } = annotateSvg(img.svg, img.width, img.height);
      if (!elements.length) throw new Error('image has no drawable elements to segment');
      const r = await post<{ segments: { label: string; ids: string[] }[] }>('/api/segment', { svg: annotated, elements });
      const segments: Segment[] = [];
      for (const s of r.segments) {
        const c = await rasterizeSvg(subsetSvg(annotated, new Set(s.ids)), img.width, img.height);
        segments.push({ ...s, mask: maskFromAlpha(c) });
      }
      return { annotated, segments };
    })();
    p.catch(() => segCache.delete(img.id));
    segCache.set(img.id, p);
  }
  return p;
}

const SEG_COLORS: [number, number, number][] = [
  [230, 25, 75], [60, 180, 75], [255, 225, 25], [0, 130, 200], [245, 130, 48], [145, 30, 180], [70, 240, 240], [240, 50, 230], [210, 245, 60], [250, 190, 212], [0, 128, 128], [170, 110, 40],
];
/** Visualize a collection of masks as one colour-coded image. */
export function masksPreview(masks: Mask[], w: number, h: number): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  masks.forEach((m, k) => {
    const col = SEG_COLORS[k % SEG_COLORS.length];
    for (let i = 0; i < w * h; i++) if (m.data[i]) img.data.set([...col, 170], i * 4);
  });
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/** Camera to project an image through: its own generation camera, else the current view fitted to the image aspect. */
export function projectionCamera(img: GalleryImage, current: CameraSnapshot): THREE.Camera {
  return img.camera ? cameraFromSnapshot(img.camera, img.camera.type === 'perspective' ? img.width / img.height : undefined) : cameraFromSnapshot(current, img.width / img.height);
}

// ---------------- P6: project image onto a 3D plane ----------------
export async function projectImage(img: GalleryImage, target: CanvasPlane, current: CameraSnapshot): Promise<string> {
  const c = await rasterizeSvg(img.svg, img.width, img.height);
  return projectImageOntoCanvas(target, c, projectionCamera(img, current));
}

// ---------------- P7: project generated content using sketch strokes ----------------
export interface StrokeProjectionResult {
  paints: Record<string, string>; // canvasId -> new paint
  groupsPreview: string; // stroke_groups / stroke_masks
  segmentsPreview: string; // image_segments
  matches: { group: number; canvasId: string; labels: string[] }[]; // matched_segments
}

export async function projectViaStrokes(img: GalleryImage, scene: Scene): Promise<StrokeProjectionResult> {
  if (!img.camera || !img.sourceCanvasIds?.length) throw new Error('this image was not generated from a sketch');
  const cam = cameraFromSnapshot(img.camera, img.camera.type === 'perspective' ? img.width / img.height : undefined);
  const W = img.width;
  const H = img.height;
  // tool decompose: stroke_groups (connected strokes, per canvas)
  const groups: { canvas: CanvasPlane; strokes: CanvasPlane['strokes'] }[] = [];
  for (const id of img.sourceCanvasIds) {
    const canvas = scene.canvases.find((c) => c.id === id);
    if (!canvas || !canvas.strokes.length) continue;
    const eps = 0.04 * Math.max(canvas.width, canvas.height);
    for (const g of groupConnected(canvas.strokes.map((s) => s.points), eps)) groups.push({ canvas, strokes: g.map((i) => canvas.strokes[i]) });
  }
  if (!groups.length) throw new Error('the source canvas has no strokes left');
  // tool translate: stroke_masks (filled hull of each group in image space, dilated)
  const strokeMasks = groups.map((g) => {
    const pts = strokesToImage(g.canvas, g.strokes, cam, W, H).flat();
    return dilate(polygonMask(convexHull(pts), W, H), Math.round(Math.max(W, H) * 0.01));
  });
  // model_3 extract: image_segments
  const seg = await segmentImage(img);
  // tool match: matched_segments
  const assign = matchSegmentsToMasks(
    seg.segments.map((s) => s.mask),
    strokeMasks,
  );
  // tool translate: project matched parts onto their original canvases
  const paints: Record<string, string> = {};
  const matches: StrokeProjectionResult['matches'] = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const segs = seg.segments.filter((_, si) => assign[si] === gi);
    if (!segs.length) continue;
    const g = groups[gi];
    matches.push({ group: gi, canvasId: g.canvas.id, labels: segs.map((s) => s.label) });
    const part = await rasterizeSvg(subsetSvg(seg.annotated, new Set(segs.flatMap((s) => s.ids))), W, H);
    const plane = { ...g.canvas, paint: paints[g.canvas.id] ?? g.canvas.paint };
    paints[g.canvas.id] = await projectImageOntoCanvas(plane, part, cam);
  }
  return {
    paints,
    groupsPreview: masksPreview(strokeMasks, W, H),
    segmentsPreview: masksPreview(seg.segments.map((s) => s.mask), W, H),
    matches,
  };
}

// ---------------- P8: project image segments onto selected plane ----------------
export async function projectSegments(img: GalleryImage, region: Vec2[], target: CanvasPlane, current: CameraSnapshot) {
  const seg = await segmentImage(img); // model_3 extract
  const regionMask = polygonMask(region, img.width, img.height);
  const chosen = coverageSelect(seg.segments.map((s) => s.mask), regionMask, 0.5); // tool select
  if (!chosen.length) throw new Error(noCoverageMessage(seg, regionMask));
  const merged = subsetSvg(seg.annotated, new Set(chosen.flatMap((i) => seg.segments[i].ids)));
  const c = await rasterizeSvg(merged, img.width, img.height);
  const cam = cameraFromSnapshot(current, img.width / img.height);
  const paint = await projectImageOntoCanvas(target, c, cam); // tool translate
  return { paint, labels: chosen.map((i) => seg.segments[i].label) };
}

function noCoverageMessage(seg: Segmentation, region: Mask) {
  const cov = seg.segments
    .map((s) => {
      const a = s.mask.data.reduce((n, v) => n + v, 0) || 1;
      let i = 0;
      for (let k = 0; k < s.mask.data.length; k++) i += s.mask.data[k] & region.data[k];
      return { label: s.label, c: i / a };
    })
    .sort((a, b) => b.c - a.c)
    .slice(0, 3)
    .map((x) => `${x.label} ${(x.c * 100).toFixed(0)}%`);
  return `no segment is at least 50% covered by the marked area (best: ${cov.join(', ')}) — mark the whole object`;
}

// ---------------- P9: extract image assets ----------------
export async function extractAssets(img: GalleryImage, region: Vec2[]): Promise<GalleryImage[]> {
  const seg = await segmentImage(img);
  const regionMask = polygonMask(region, img.width, img.height);
  const chosen = coverageSelect(seg.segments.map((s) => s.mask), regionMask, 0.5);
  if (!chosen.length) throw new Error(noCoverageMessage(seg, regionMask));
  return chosen.map((i) => {
    const s = seg.segments[i];
    const bb = maskBBox(s.mask) ?? [0, 0, img.width, img.height];
    const pad = 4;
    const box = [Math.max(0, bb[0] - pad), Math.max(0, bb[1] - pad), Math.min(img.width, bb[2] + 2 * pad), Math.min(img.height, bb[3] + 2 * pad)];
    const svg = cropSvg(subsetSvg(seg.annotated, new Set(s.ids)), img.width, img.height, box);
    return makeImage('extracted_asset', 'model_3 extract + tool select', svg, Math.round(box[2]), Math.round(box[3]), { parentId: img.id, prompt: s.label });
  });
}

// ---------------- P10: inpaint ----------------
export function inpaintMask(img: GalleryImage, polygon: Vec2[]) {
  const m = polygonMask(polygon, img.width, img.height);
  return { mask: m, png: maskToDataUrl(m), bbox: maskBBox(m) };
}

export async function inpaint(img: GalleryImage, polygon: Vec2[]) {
  const { png, bbox } = inpaintMask(img, polygon); // tool translate -> inpaint_mask
  if (!bbox) throw new Error('mark a region first');
  const r = await post<{ svg: string }>('/api/inpaint', { svg: img.svg, polygon, maskPng: png, bbox, width: img.width, height: img.height });
  const clipId = newId('clip');
  const pts = polygon.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  // composite: the patch only replaces pixels inside the mask
  const svg = wrapSvg(
    img.width,
    img.height,
    `<defs><clipPath id="${clipId}"><polygon points="${pts}"/></clipPath></defs>` +
      nestSvg(img.svg, 0, 0, img.width, img.height) +
      `<g clip-path="url(#${clipId})">${nestSvg(r.svg, 0, 0, img.width, img.height)}</g>`,
  );
  return makeImage('text_image', 'model_1 modify (inpaint)', svg, img.width, img.height, { parentId: img.id });
}

// ---------------- P11: outpaint ----------------
export async function outpaint(img: GalleryImage, factor: number) {
  const r = await post<{ svg: string; width: number; height: number; offsetX: number; offsetY: number }>('/api/outpaint', {
    svg: img.svg,
    width: img.width,
    height: img.height,
    factor,
  });
  const svg = wrapSvg(r.width, r.height, nestSvg(r.svg, 0, 0, r.width, r.height) + nestSvg(img.svg, r.offsetX, r.offsetY, img.width, img.height));
  return makeImage('text_image', 'model_4 expand', svg, r.width, r.height, { parentId: img.id });
}

// ---------------- P12–P15: one-shot image operations ----------------
export async function imageOp(img: GalleryImage, op: 'variation' | 'style' | 'to-sketch' | 'contours', style?: string) {
  const r = await post<{ svg: string }>(`/api/${op}`, { svg: img.svg, style, width: img.width, height: img.height });
  const meta: Record<typeof op, [ImageKind, string]> = {
    variation: ['text_image', 'model_2 modify (variation)'],
    style: ['text_image', 'model_1 modify (style)'],
    'to-sketch': ['converted_sketch', 'model_7 translate'],
    contours: ['contour_sketch', 'model_8 extract'],
  };
  const [kind, label] = meta[op];
  return makeImage(kind, label, r.svg, img.width, img.height, { parentId: img.id, prompt: style });
}

// ---------------- P16: semantic painting ----------------
export async function synthesizeSemantic(map: { png: string; grid: string; legend: string; cols: number; width: number; height: number }) {
  const r = await post<{ svg: string }>('/api/semantic', { mapPng: map.png, grid: map.grid, legend: map.legend, gridCols: map.cols, width: map.width, height: map.height });
  return makeImage('semantic_image', 'model_6 generate', r.svg, map.width, map.height);
}

// ---------------- P17: depth layers ----------------
export async function depthLayers(img: GalleryImage, k: number) {
  const { svg: annotated, elements } = annotateSvg(img.svg, img.width, img.height);
  if (!elements.length) throw new Error('image has no drawable elements');
  const r = await post<{ depths: Record<string, number> }>('/api/depth', { svg: annotated, elements }); // model_5 extract
  const depthSvg = wrapSvg(img.width, img.height, `<rect width="${img.width}" height="${img.height}" fill="#000"/>` + nestSvg(depthRecolor(annotated, r.depths), 0, 0, img.width, img.height));
  const depthMap = makeImage('depth_map', 'model_5 extract', depthSvg, img.width, img.height, { parentId: img.id });
  const ids = elements.map((e) => e.id);
  const cluster = kmeans1d(ids.map((id) => r.depths[id]), k); // tool assign
  const nLayers = Math.max(...cluster) + 1;
  const layers: GalleryImage[] = [];
  for (let L = 0; L < nLayers; L++) {
    const keep = new Set(ids.filter((_, i) => cluster[i] === L));
    if (!keep.size) continue;
    layers.push(
      makeImage('image_layer', 'tool assign (depth clusters)', subsetSvg(annotated, keep), img.width, img.height, {
        parentId: img.id,
        prompt: `layer ${L + 1}/${nLayers} (${L === 0 ? 'nearest' : L === nLayers - 1 ? 'farthest' : 'middle'})`,
      }),
    );
  }
  return { depthMap, layers };
}

// ---------------- P18: sky ----------------
export async function generateSky(prompt: string) {
  const r = await post<{ svg: string }>('/api/sky', { prompt });
  return makeImage('sky_texture', 'model_9 generate', r.svg, 2048, 1024, { prompt });
}

// ---------------- P19: camera path ----------------
export interface CameraPath {
  curve: THREE.CatmullRomCurve3;
  quats: THREE.Quaternion[];
  points: THREE.Vector3[];
}
export function buildCameraPath(bookmarks: CameraSnapshot[]): CameraPath {
  if (bookmarks.length < 2) throw new Error('bookmark at least two viewpoints');
  const pts = bookmarks.map((b) => new THREE.Vector3(...b.position));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  return { curve, quats: bookmarks.map((b) => new THREE.Quaternion(...b.quaternion)), points: curve.getPoints(Math.max(50, bookmarks.length * 40)) };
}
export function samplePath(path: CameraPath, t: number) {
  const n = path.quats.length - 1;
  const f = Math.min(n - 1e-6, Math.max(0, t * n));
  const i = Math.floor(f);
  const local = f - i;
  const s = local * local * (3 - 2 * local); // ease between bookmarks
  const q = path.quats[i].clone().slerp(path.quats[i + 1], s);
  // map t to curve parameter at the same bookmark segment (CatmullRom passes through control points at i/n)
  const pos = path.curve.getPoint((i + s) / n);
  return { pos, q };
}

export function unionAll(ms: Mask[], w: number, h: number) {
  return unionMasks(ms, w, h);
}
