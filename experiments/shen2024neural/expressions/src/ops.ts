// The design's processes P1–P19, wiring human inputs, tools and model calls to state.
import { runModel } from './api';
import { addImage, commitScene, currentScene, getState, setState, trace, uid, updateTrace } from './state/store';
import type { Box, CameraView, ImageAsset, ImageKind, Rect01, Scene, ScenePoint } from './state/types';
import { billboardAt, billboardOnCanvas, canvasInFront, placeStrokes, renderCanvasSvg, renderViewSvg } from './tools/geometry';
import { assignLayers, chooseSegments, groupMasks, groupStrokes, matchSegments } from './tools/strokes';
import { rectToBox, regionToMask, subsetSvg, svgAspect, tagElements, unionBox, validateSvg, viewBoxOf } from './tools/svg';
import { buildCameraPath } from './tools/camera';
import type { SceneViewer } from './three/viewer';

/** Run one transformation, recording it in the process trace. */
async function step<T>(process: string, label: string, fn: () => Promise<T> | T): Promise<T> {
  const id = trace(process, label, 'running');
  setState((s) => ({ busy: s.busy + 1 }));
  try {
    const out = await fn();
    updateTrace(id, 'ok');
    return out;
  } catch (e: any) {
    updateTrace(id, 'error', e?.message ?? String(e));
    throw e;
  } finally {
    setState((s) => ({ busy: Math.max(0, s.busy - 1) }));
  }
}

export interface Recipe { op: string; args: any[] }

function newImage(kind: ImageKind, designId: string, title: string, svg: string, extra: Partial<ImageAsset> = {}): ImageAsset {
  return { id: uid('img'), kind, designId, title, svg: validateSvg(svg), createdAt: Date.now(), ...extra };
}

const imageById = (id: string) => {
  const img = getState().images.find((i) => i.id === id);
  if (!img) throw new Error('image not found');
  return img;
};

// ───────────────────────── P1: sketch strokes onto canvases ─────────────────────────

/** P1 [human generate] (scene side): add a canvas to the scene in front of the camera. */
export function addCanvas(view: CameraView) {
  const scene = currentScene();
  const c = canvasInFront(view, `Canvas ${scene.canvases.length + 1}`, 4);
  commitScene({ ...scene, canvases: [...scene.canvases, c] }, `add ${c.name}`, 'P1');
  setState(() => ({ selectedCanvasId: c.id }));
  trace('P1', '[human generate] -> scene_2 (canvas added)');
}

export function updateCanvas(id: string, patch: Partial<Scene['canvases'][number]>, label = 'move canvas') {
  const scene = currentScene();
  commitScene({ ...scene, canvases: scene.canvases.map((c) => (c.id === id ? { ...c, ...patch } : c)) }, label, 'P1');
}

export function deleteCanvas(id: string) {
  const scene = currentScene();
  commitScene({
    ...scene,
    canvases: scene.canvases.filter((c) => c.id !== id),
    strokes: scene.strokes.filter((s) => s.canvasId !== id),
  }, 'delete canvas', 'P1');
  setState((s) => ({ selectedCanvasId: null, sketch: s.sketch.map((k) => (k.placedOn === id ? { ...k, placedOn: undefined } : k)) }));
}

/** P1 [tool translate]: scene_2 + sketch_1 + stroke_1 + target_canvas_1 -> scene_3 + sketch_2 */
export function placeSelectedStrokes() {
  const s = getState();
  if (!s.selectedCanvasId) throw new Error('select a target canvas first');
  if (!s.strokeSelection.length) throw new Error('select strokes on the sketch pad first');
  const res = placeStrokes(currentScene(s), s.sketch, s.strokeSelection, s.selectedCanvasId);
  commitScene(res.scene, `place ${s.strokeSelection.length} stroke(s)`, 'P1');
  setState(() => ({ sketch: res.sketch, strokeSelection: [] }));
  trace('P1', '[tool translate] -> scene_3 + sketch_2');
}

// ───────────────────────── P2: text to image ─────────────────────────

/** P2 (text_prompt_1) -> [model_1 generate]~ -> (text_image_1) */
export async function generateTextImage(prompt: string) {
  if (!prompt.trim()) throw new Error('enter a prompt');
  const { svg } = await step('P2', '[model_1 generate]~ -> text_image_1', () => runModel('generate', { prompt }));
  addImage(newImage('text_image', 'text_image_1', prompt.slice(0, 60), svg, { prompt, recipe: { op: 'generateTextImage', args: [prompt] } }));
}

// ───────────────────────── P3 / P4 / P5: renders to conditioned images ─────────────────────────

/** P3 [tool translate]: scene_3 + sketch_2 + canvas_selection_1 -> canvas_render_1 */
export function renderCanvas(canvasId: string): string {
  trace('P3', '[tool translate] -> canvas_render_1');
  return renderCanvasSvg(currentScene(), canvasId);
}

/** P3 (canvas_render_1) + (canvas_prompt_1) -> [model_2 generate]~ -> (sketch_image_1) */
export async function generateFromCanvas(canvasId: string, render: string, prompt: string) {
  if (!prompt.trim()) throw new Error('describe what the sketch shows');
  const { svg } = await step('P3', '[model_2 generate]~ -> sketch_image_1', () => runModel('sketch2image', { condition: render, prompt }));
  const canvas = currentScene().canvases.find((c) => c.id === canvasId);
  addImage(newImage('sketch_image', 'sketch_image_1', `${canvas?.name ?? 'canvas'}: ${prompt.slice(0, 40)}`, svg, {
    prompt, canvasId, recipe: { op: 'generateFromCanvas', args: [canvasId, render, prompt] },
  }));
}

/** P4 [tool translate]: scene_3 + camera_view_1 -> view_render_1 */
export function renderView(view: CameraView): string {
  trace('P4', '[tool translate] -> view_render_1');
  return renderViewSvg(currentScene(), view);
}

/** P4 (view_render_1) + (view_prompt_1) -> [model_2 generate]~ -> (view_image_1) */
export async function generateFromView(view: CameraView, render: string, prompt: string) {
  if (!prompt.trim()) throw new Error('describe the view');
  const { svg } = await step('P4', '[model_2 generate]~ -> view_image_1', () => runModel('sketch2image', { condition: render, prompt }));
  addImage(newImage('view_image', 'view_image_1', `view: ${prompt.slice(0, 40)}`, svg, {
    prompt, cameraView: view, recipe: { op: 'generateFromView', args: [view, render, prompt] },
  }));
}

/** P5 [human generate] -> scene_4 + overlay_sketch_1; then [tool translate] -> overlay_render_1 + background_render_1 */
export function commitOverlay(view: CameraView, strokes: { points: [number, number][]; color: string; width: number }[]) {
  if (!strokes.length) throw new Error('draw something on the overlay first');
  const scene = currentScene();
  const c = canvasInFront(view, `Overlay ${scene.canvases.filter((k) => k.overlay).length + 1}`, 3, undefined, true);
  const placed = strokes.map((s) => ({ id: uid('os'), canvasId: c.id, points: s.points, color: s.color, width: s.width }));
  commitScene({ ...scene, canvases: [...scene.canvases, c], strokes: [...scene.strokes, ...placed] }, 'overlay sketch', 'P5');
  trace('P5', '[human generate] -> scene_4 + overlay_sketch_1');
  const after = currentScene();
  const overlay = renderCanvasSvg(after, c.id);
  const background = renderViewSvg(after, view, { exclude: [c.id] });
  trace('P5', '[tool translate] -> overlay_render_1 + background_render_1');
  return { canvasId: c.id, overlay, background };
}

/** P5 (overlay_render_1) + (background_render_1) + (reference_prompt_1) -> [model_2 generate]~ -> (referenced_image_1) */
export async function generateFromOverlay(overlay: string, background: string, prompt: string, view?: CameraView) {
  if (!prompt.trim()) throw new Error('describe what you drew');
  const { svg } = await step('P5', '[model_2 generate]~ -> referenced_image_1', () => runModel('reference', { overlay, background, prompt }));
  addImage(newImage('referenced_image', 'referenced_image_1', `overlay: ${prompt.slice(0, 40)}`, svg, {
    prompt, cameraView: view, recipe: { op: 'generateFromOverlay', args: [overlay, background, prompt, view] },
  }));
}

// ───────────────────────── P6: place view image in scene ─────────────────────────

/** P6 (scene_3) + (view_image_1) + (image_target_1) -> [tool translate] -> (scene_7) */
export function placeImageAtPoint(imageId: string, target: ScenePoint, height = 2) {
  const img = imageById(imageId);
  const scene = currentScene();
  const b = billboardAt(target, img.svg, img.title, svgAspect(img.svg), height, 'P6');
  commitScene({ ...scene, billboards: [...scene.billboards, b] }, `place ${img.designId}`, 'P6');
  trace('P6', '[tool translate] -> scene_7');
}

// ───────────────────────── P7: lift a sketch image into 3D ─────────────────────────

/** P7 scene_3 + sketch_2 + sketch_image_1 -> decompose -> masks -> model_3 extract -> match -> scene_5 */
export async function liftSketchImage(imageId: string) {
  const img = imageById(imageId);
  if (!img.canvasId) throw new Error('this image is not linked to a canvas');
  const scene = currentScene();
  const canvas = scene.canvases.find((c) => c.id === img.canvasId);
  if (!canvas) throw new Error('the canvas this image came from no longer exists');
  const strokes = scene.strokes.filter((s) => s.canvasId === canvas.id && !s.hidden);
  if (!strokes.length) throw new Error('the canvas has no visible strokes');

  const groups = await step('P7', '[tool decompose] -> (stroke_groups_1)*', () => groupStrokes(strokes));
  const masks = await step('P7', '[tool translate] -> (stroke_masks_1)*', () => groupMasks(groups, 512));
  const tagged = tagElements(img.svg);
  const { segments } = await step('P7', '[model_3 extract] -> (image_segments_1)*', () =>
    runModel<{ segments: { box: number; label: string; elements: number[] }[] }>('segment', { svg: tagged.svg, elements: tagged.elements, boxes: masks }));
  const withBoxes = segmentsWithBoxes(tagged, segments);
  const matched = await step('P7', '[tool match] -> (matched_segments_1)*', () => matchSegments(masks, withBoxes));
  if (!matched.length) throw new Error('no image segment matched any stroke group');

  await step('P7', '[tool translate] -> scene_5', () => {
    const s = currentScene();
    const billboards = matched.map((m, i) => billboardOnCanvas(canvas, subsetSvg(tagged.svg, m.segment.elements, m.segment.bbox), m.segment.label, m.segment.bbox, i));
    const matchedStrokeIds = new Set(matched.flatMap((m) => groups[m.mask].map((g) => g.id)));
    commitScene({
      ...s,
      billboards: [...s.billboards, ...billboards],
      strokes: s.strokes.map((k) => (matchedStrokeIds.has(k.id) ? { ...k, hidden: true } : k)),
    }, `lift ${matched.length} segment(s) onto ${canvas.name}`, 'P7');
  });
  return matched.length;
}

interface SegWithBox { box: number; label: string; elements: number[]; bbox: Box }

function segmentsWithBoxes(tagged: ReturnType<typeof tagElements>, segments: { box: number; label: string; elements: number[] }[]): SegWithBox[] {
  const out: SegWithBox[] = [];
  for (const s of segments) {
    const bbox = unionBox(s.elements.map((k) => tagged.elements[k]?.bbox).filter(Boolean).map((b) => ({ x: b![0], y: b![1], w: b![2], h: b![3] })));
    if (bbox && bbox.w > 1 && bbox.h > 1) out.push({ ...s, bbox });
  }
  return out;
}

// ───────────────────────── P8 / P9: segment regions of a text image ─────────────────────────

async function segmentRegion(process: 'P8' | 'P9', imageId: string, region: Rect01, idx: string) {
  const img = imageById(imageId);
  const box = rectToBox(img.svg, region);
  const tagged = tagElements(img.svg);
  const { segments } = await step(process, `[model_3 extract] -> (image_segments_${idx})*`, () =>
    runModel<{ segments: { box: number; label: string; elements: number[] }[] }>('segment', { svg: tagged.svg, elements: tagged.elements, boxes: [box] }));
  const chosen = await step(process, process === 'P8' ? '[tool select] -> (chosen_segments_1)*' : '[tool select] -> (extracted_assets_1)*', () =>
    chooseSegments(box, segmentsWithBoxes(tagged, segments), 0.5));
  if (!chosen.length) throw new Error('no segment found inside the selected region — try a larger box');
  return { img, tagged, chosen };
}

/** P8 (scene_3) + (text_image_1) + (region_1) + (segment_target_1) -> model_3 extract -> tool select -> tool translate -> (scene_6) */
export async function placeRegionInScene(imageId: string, region: Rect01, target: ScenePoint, height = 1.5) {
  const { tagged, chosen } = await segmentRegion('P8', imageId, region, '2');
  await step('P8', '[tool translate] -> scene_6', () => {
    const s = currentScene();
    const all = unionBox(chosen.map((c) => c.bbox))!;
    const svg = subsetSvg(tagged.svg, chosen.flatMap((c) => c.elements), all);
    const label = chosen.map((c) => c.label).join(' + ');
    const b = billboardAt(target, svg, label, all.w / all.h, height, 'P8');
    commitScene({ ...s, billboards: [...s.billboards, b] }, `place segment "${label}"`, 'P8');
  });
}

/** P9 (text_image_1) + (region_2) -> model_3 extract -> tool select -> (extracted_assets_1)* */
export async function extractAssets(imageId: string, region: Rect01) {
  const { img, tagged, chosen } = await segmentRegion('P9', imageId, region, '3');
  for (const c of chosen) {
    addImage(newImage('extracted_asset', 'extracted_assets_1', c.label, subsetSvg(tagged.svg, c.elements, c.bbox), { parentId: img.id }), false);
  }
  return chosen.length;
}

// ───────────────────────── P10–P15: edit a text image ─────────────────────────

/** P10 (text_image_1) + (inpaint_region_1) -> [tool translate] -> (inpaint_mask_1) -> [model_1 modify]~ -> (text_image_2) */
export async function inpaint(imageId: string, region: Rect01) {
  const img = imageById(imageId);
  const mask = await step('P10', '[tool translate] -> inpaint_mask_1', () => regionToMask(img.svg, region));
  const { svg } = await step('P10', '[model_1 modify]~ -> text_image_2', () => runModel('inpaint', { svg: img.svg, mask }));
  addImage(newImage('text_image', 'text_image_2', `inpaint of ${img.title}`, svg, { parentId: img.id, recipe: { op: 'inpaint', args: [imageId, region] } }));
}

/** P11 (text_image_1) -> [model_4 expand]~ -> (text_image_3) */
export async function outpaint(imageId: string) {
  const img = imageById(imageId);
  const vb = viewBoxOf(img.svg);
  // model_4 works in a fixed 512 frame; normalise other frames by nesting
  const input = vb.x === 0 && vb.y === 0 && vb.w === 512 && vb.h === 512 ? img.svg : normaliseTo512(img.svg);
  const { svg } = await step('P11', '[model_4 expand]~ -> text_image_3', () => runModel('outpaint', { svg: input }));
  addImage(newImage('text_image', 'text_image_3', `outpaint of ${img.title}`, svg, { parentId: img.id, recipe: { op: 'outpaint', args: [imageId] } }));
}

function normaliseTo512(svg: string): string {
  const vb = viewBoxOf(svg);
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><svg x="0" y="0" width="512" height="512" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}">${inner}</svg></svg>`;
}

/** P12 (text_image_1) -> [model_2 modify]~ -> (text_image_4) */
export async function variation(imageId: string) {
  const img = imageById(imageId);
  const { svg } = await step('P12', '[model_2 modify]~ -> text_image_4', () => runModel('variation', { svg: img.svg }));
  addImage(newImage('text_image', 'text_image_4', `variation of ${img.title}`, svg, { parentId: img.id, recipe: { op: 'variation', args: [imageId] } }));
}

/** P13 (text_image_1) + (style_prompt_1) -> [model_1 modify]~ -> (text_image_5) */
export async function restyle(imageId: string, style: string) {
  if (!style.trim()) throw new Error('describe a style');
  const img = imageById(imageId);
  const { svg } = await step('P13', '[model_1 modify]~ -> text_image_5', () => runModel('restyle', { svg: img.svg, style }));
  addImage(newImage('text_image', 'text_image_5', `${style.slice(0, 30)} style of ${img.title}`, svg, { parentId: img.id, prompt: style, recipe: { op: 'restyle', args: [imageId, style] } }));
}

/** P14 (text_image_1) -> [model_7 translate]~ -> (converted_sketch_1) */
export async function toSketch(imageId: string) {
  const img = imageById(imageId);
  const { svg } = await step('P14', '[model_7 translate]~ -> converted_sketch_1', () => runModel('tosketch', { svg: img.svg }));
  addImage(newImage('converted_sketch', 'converted_sketch_1', `sketch of ${img.title}`, svg, { parentId: img.id, recipe: { op: 'toSketch', args: [imageId] } }));
}

/** P15 (text_image_1) -> [model_8 extract] -> (contour_sketch_1) */
export async function contours(imageId: string) {
  const img = imageById(imageId);
  const { svg } = await step('P15', '[model_8 extract] -> contour_sketch_1', () => runModel('contours', { svg: img.svg }));
  addImage(newImage('contour_sketch', 'contour_sketch_1', `contours of ${img.title}`, svg, { parentId: img.id }));
}

// ───────────────────────── P16: semantic map ─────────────────────────

export interface SemanticRegion { label: string; color: string; width: number; points: [number, number][] }

/** P16 (scene_3) + (semantic_map_1) -> [model_6 generate]~ -> (semantic_image_1) */
export async function generateFromSemantic(regions: SemanticRegion[], view: CameraView) {
  if (!regions.length) throw new Error('paint at least one labelled region');
  const byLabel = new Map<string, string[]>();
  for (const r of regions) {
    // a brush stroke of width w is described as its centre line plus width
    const d = r.points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * 512).toFixed(0)} ${(y * 512).toFixed(0)}`).join(' ');
    byLabel.set(r.label, [...(byLabel.get(r.label) ?? []), `${d} (brush width ${r.width.toFixed(0)})`]);
  }
  const payload = [...byLabel.entries()].map(([label, paths]) => ({ label, path: paths.join(' ; ') }));
  const context = renderViewSvg(currentScene(), view);
  const { svg } = await step('P16', '[model_6 generate]~ -> semantic_image_1', () => runModel('semantic', { regions: payload, context }));
  addImage(newImage('semantic_image', 'semantic_image_1', `semantic: ${[...byLabel.keys()].join(', ')}`, svg, {
    cameraView: view, recipe: { op: 'generateFromSemantic', args: [regions, view] },
  }));
}

// ───────────────────────── P17: depth layers ─────────────────────────

/** P17 (text_image_1) + (layer_count_1) -> [model_5 extract] -> (depth_map_1) -> [tool assign] -> (image_layers_1)* */
export async function depthLayers(imageId: string, layerCount: number) {
  const img = imageById(imageId);
  const tagged = tagElements(img.svg);
  if (tagged.elements.length < 2) throw new Error('image has too few separable elements to layer');
  const { depths } = await step('P17', '[model_5 extract] -> depth_map_1', () =>
    runModel<{ depths: number[] }>('depth', { svg: tagged.svg, elements: tagged.elements }));
  const layers = await step('P17', '[tool assign] -> (image_layers_1)*', () => assignLayers(depths, layerCount));
  let n = 0;
  layers.forEach((ks, i) => {
    if (!ks.length) return;
    n++;
    addImage(newImage('image_layer', 'image_layers_1', `layer ${i + 1}/${layers.length} (${i === 0 ? 'nearest' : i === layers.length - 1 ? 'farthest' : 'mid'}) of ${img.title}`,
      subsetSvg(tagged.svg, ks), { parentId: img.id }), false);
  });
  return n;
}

// ───────────────────────── P18: sky ─────────────────────────

/** P18 (scene_3) + (sky_prompt_1) -> [model_9 generate]~ -> (sky_texture_1) -> [tool translate] -> (scene_8) */
export async function generateSky(prompt: string) {
  if (!prompt.trim()) throw new Error('describe the sky');
  const { svg } = await step('P18', '[model_9 generate]~ -> sky_texture_1', () => runModel('sky', { prompt }));
  const sky = validateSvg(svg);
  await step('P18', '[tool translate] -> scene_8', () => {
    commitScene({ ...currentScene(), sky }, `sky: ${prompt.slice(0, 30)}`, 'P18');
  });
}

export function removeSky() {
  const { sky: _s, ...rest } = currentScene();
  commitScene(rest, 'remove sky', 'P18');
}

// ───────────────────────── P19: camera tour ─────────────────────────

/** P19 [human specify] -> (camera_bookmarks_1)* */
export function addBookmark(view: CameraView) {
  setState((s) => ({ bookmarks: [...s.bookmarks, { ...view, id: uid('cam'), name: `Shot ${s.bookmarks.length + 1}` }] }));
  trace('P19', '[human specify] -> (camera_bookmarks_1)*');
}

/** P19 [tool translate] -> camera_path_1 ; [tool execute] -> tour_1 */
export async function recordTour(viewer: SceneViewer, secondsPerShot: number, record = true): Promise<Blob | null> {
  const bookmarks = getState().bookmarks;
  const path = await step('P19', '[tool translate] -> camera_path_1', () => buildCameraPath(bookmarks));
  return step('P19', '[tool execute] -> tour_1', () => viewer.playTour(path, secondsPerShot * 1000 * (bookmarks.length - 1), record));
}

// ───────────────────────── regeneration of generative outputs ─────────────────────────

const REGEN: Record<string, (...a: any[]) => Promise<unknown>> = {
  generateTextImage, generateFromCanvas, generateFromView, generateFromOverlay, inpaint, outpaint, variation, restyle, toSketch, generateFromSemantic,
};

export async function regenerate(img: ImageAsset) {
  if (!img.recipe) throw new Error('this image cannot be regenerated');
  const fn = REGEN[img.recipe.op];
  if (!fn) throw new Error(`unknown recipe ${img.recipe.op}`);
  await fn(...img.recipe.args);
}

export function deleteImage(id: string) {
  setState((s) => ({ images: s.images.filter((i) => i.id !== id), selectedImageId: s.selectedImageId === id ? null : s.selectedImageId }));
}

export function deleteBillboard(id: string) {
  const s = currentScene();
  commitScene({ ...s, billboards: s.billboards.filter((b) => b.id !== id) }, 'delete placed image', 'scene');
}
