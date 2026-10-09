// One function per design process: wires human input → tool steps (pipeline.ts) → model calls (api.ts)
// → tool compose (placing results on the canvas, which yields the *_canvas representations).
import { model1, model2Expand, model3Extract } from './api.ts';
import {
  bbox,
  buildGenerationRequest,
  buildLensRequest,
  buildRedrawRequest,
  buildRemixRequest,
  buildSemanticRequests,
  buildStampRequest,
  buildStyleRequests,
  buildTransformRequests,
  buildVariationRequests,
  center,
  composeStampPrompt,
  composeStrokePrompts,
  computeTagWeights,
  localTagsOf,
  rectAround,
  samplePath,
  type SourceContent,
  type TagWeight,
} from './pipeline.ts';
import { currentSvg, renderRegionPng, svgDataUrl } from './raster.ts';
import { uid, useStore } from './store.ts';
import type { CanvasItem, Crop, GenRequest, ImageItem, Point, Provenance, Rect } from './types.ts';

const S = () => useStore.getState();
const pageItems = () => S().page().items;

/** Requests kept in memory so failed or unsatisfying results can be regenerated. */
const requestCache = new Map<string, GenRequest>();

function withAugmentation(req: GenRequest): GenRequest {
  const { useAugmented, augmentedPrompt } = S();
  if (!useAugmented || !augmentedPrompt.trim()) return req;
  if (!['semantic', 'stamp', 'transform', 'lens'].includes(req.kind)) return req;
  return { ...req, augmentedIntent: augmentedPrompt };
}

function weightsToTags(w: TagWeight[]): Provenance['tags'] {
  return w.map((t) => ({ text: t.text, weight: t.weight, global: t.global, tagId: t.tagId }));
}

function summarize(r: GenRequest): string {
  const bits = [`${r.op} · ${r.kind}`];
  if (r.style) bits.push(`style: ${r.style}`);
  if (r.control) bits.push(`control: ${r.control.type} ${r.control.weight}`);
  if (r.guidanceScale !== undefined) bits.push(`guidance: ${r.guidanceScale}`);
  if (r.fidelity) bits.push(`fidelity: ${r.fidelity}`);
  if (r.prompt) bits.push(`prompt: ${r.prompt}`);
  return bits.join(' | ');
}

/** Render selected items (or anything in a region) as model input. */
export async function sourceFromItems(items: CanvasItem[]): Promise<{ content: SourceContent; rect: Rect }> {
  const visual = items.filter((i) => i.kind !== 'tag');
  if (!visual.length) throw new Error('Select a sketch, image or drawing first.');
  const rect = bbox(visual);
  const pad = 8;
  const r = { x: rect.x - pad, y: rect.y - pad, w: rect.w + 2 * pad, h: rect.h + 2 * pad };
  const png = await renderRegionPng(visual, r);
  const single = visual.length === 1 && visual[0].kind === 'image' ? currentSvg(visual[0]) : undefined;
  return { content: { png, svg: single }, rect };
}

function selectedItems(): CanvasItem[] {
  const sel = new Set(S().selection);
  return pageItems().filter((i) => sel.has(i.id));
}

/**
 * Run model_1 for each request, showing placeholders at the target rects (generative output is
 * visible as pending → ready/error), then record the resulting canvas in history.
 */
async function runModel1(
  label: string,
  requests: GenRequest[],
  rects: Rect[],
  provenance: (i: number, r: GenRequest) => Provenance,
  detail?: string,
): Promise<string[]> {
  const act = S().startActivity(label, detail);
  const ids = requests.map(() => uid('img'));
  const placeholders: ImageItem[] = requests.map((r, i) => ({
    id: ids[i],
    kind: 'image',
    ...rects[i],
    createdAt: Date.now(),
    src: '',
    status: 'pending',
    label: r.kind === 'semantic' || r.kind === 'stamp' ? r.prompt : undefined,
    provenance: { ...provenance(i, r), summary: summarize(r) },
  }));
  S().addItems(placeholders);
  const results = await Promise.allSettled(
    requests.map(async (r, i) => {
      const req = withAugmentation(r);
      requestCache.set(ids[i], req);
      await fillFromModel(ids[i], req);
    }),
  );
  const failed = results.filter((r) => r.status === 'rejected').length;
  S().endActivity(act, failed ? `${failed} of ${requests.length} failed` : undefined);
  S().commit(label);
  return ids;
}

async function fillFromModel(id: string, req: GenRequest) {
  try {
    const svg = await model1(req);
    S().updateItem(id, {
      status: 'ready',
      svg,
      src: svgDataUrl(svg),
      versions: [{ svg, overlay: [] }],
      versionIndex: 0,
      error: undefined,
    } as Partial<ImageItem>);
  } catch (e) {
    S().updateItem(id, { status: 'error', error: (e as Error).message } as Partial<ImageItem>);
    throw e;
  }
}

/** Regenerate a generated item from the same request (~: regeneration). */
export async function regenerate(id: string) {
  const req = requestCache.get(id);
  if (!req) throw new Error('The request for this item is not available any more (page was reloaded).');
  S().updateItem(id, { status: 'pending', error: undefined } as Partial<ImageItem>);
  const act = S().startActivity('Regenerate');
  try {
    await fillFromModel(id, req);
    S().endActivity(act);
    S().commit('regenerate');
  } catch (e) {
    S().endActivity(act, (e as Error).message);
  }
}
export const canRegenerate = (id: string) => requestCache.has(id);

// ------------------------------------------------------------------ process 2

export async function generateFromSelection() {
  const items = selectedItems();
  const { content, rect } = await sourceFromItems(items);
  const style = S().styleChoice;
  const request = buildGenerationRequest(content, style); // tool compose → generation_request
  const size = Math.max(200, Math.min(rect.h, 320));
  const target = { x: rect.x + rect.w + 40, y: rect.y, w: size, h: size };
  await runModel1(`Generate sketch (${style})`, [request], [target], () => ({
    op: 'select-generate',
    sources: items.filter((i) => i.kind !== 'tag').map((i) => ({ itemId: i.id, relation: 'source' })),
    tags: [],
  }));
}

// ------------------------------------------------------------------ process 3

export interface PathPreview {
  samples: Point[];
  weights: TagWeight[][];
  prompts: string[];
}

/** tool extract (tag_weights) + tool compose (stroke_prompts); also used for the live preview. */
export function previewSemanticPath(path: Point[]): PathPreview {
  const samples = samplePath(path);
  const p = S().page();
  const weights = computeTagWeights(samples, localTagsOf(p.items), p.globalTags);
  return { samples, weights, prompts: composeStrokePrompts(weights) };
}

export async function runSemanticPath(path: Point[]) {
  const { samples, weights, prompts } = previewSemanticPath(path);
  if (prompts.every((p) => !p.trim()))
    throw new Error('No intent tags near this path. Add global tags or place local tags on the canvas first.');
  const requests = buildSemanticRequests(prompts);
  await runModel1(
    'Semantic path',
    requests,
    samples.map((s) => rectAround(s)),
    (i) => ({ op: 'semantic', sources: [], tags: weightsToTags(weights[i]), prompt: prompts[i] }),
    prompts.map((p, i) => `${i + 1}. ${p}`).join('\n'),
  );
}

// ------------------------------------------------------------------ process 4

export async function runTransformPath(path: Point[]) {
  const items = selectedItems();
  const { content } = await sourceFromItems(items);
  const samples = samplePath(path);
  const p = S().page();
  const weights = computeTagWeights(samples, localTagsOf(p.items), p.globalTags);
  const requests = buildTransformRequests(content, weights); // tool compose → transform_requests
  await runModel1(
    'Transformation path',
    requests,
    samples.map((s) => rectAround(s)),
    (i, r) => ({
      op: 'transform',
      sources: items.filter((x) => x.kind !== 'tag').map((x) => ({ itemId: x.id, relation: 'source' })),
      tags: weightsToTags(weights[i]),
      prompt: r.prompt,
    }),
    requests.map((r, i) => `${i + 1}. ${r.prompt || '(no tags nearby)'}`).join('\n'),
  );
}

// ------------------------------------------------------------------ process 5

export async function runVariationPath(path: Point[]) {
  const items = selectedItems();
  const { content, rect } = await sourceFromItems(items);
  const samples = samplePath(path);
  const requests = buildVariationRequests(content, rect, samples); // tool translate → variation_requests
  await runModel1(
    'Variation path',
    requests,
    samples.map((s) => rectAround(s)),
    () => ({
      op: 'variation',
      sources: items.filter((x) => x.kind !== 'tag').map((x) => ({ itemId: x.id, relation: 'source' })),
      tags: [],
    }),
    requests.map((r, i) => `${i + 1}. ${r.control!.type} ${r.control!.weight} · guidance ${r.guidanceScale}`).join('\n'),
  );
}

// ------------------------------------------------------------------ process 6

function itemUnder(p: Point, exclude: Set<string>): CanvasItem | undefined {
  const items = pageItems();
  for (let k = items.length - 1; k >= 0; k--) {
    const it = items[k];
    if (exclude.has(it.id) || it.kind === 'tag' || it.kind === 'text') continue;
    if (it.kind === 'image' && it.status !== 'ready') continue;
    if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return it;
  }
}

export async function runStylePath(path: Point[]) {
  const items = selectedItems();
  const { content: reference, rect } = await sourceFromItems(items);
  const samples = samplePath(path);
  const exclude = new Set(items.map((i) => i.id));
  const under = samples.map((s) => itemUnder(s, exclude));
  const contents = await Promise.all(under.map(async (u) => (u ? (await sourceFromItems([u])).content : null)));
  const requests = buildStyleRequests(reference, rect, samples, contents); // tool translate → style_requests
  await runModel1(
    'Style path',
    requests,
    samples.map((s, i) => (under[i] ? rectAround(center(under[i]!), Math.max(under[i]!.w, 140)) : rectAround(s))).map(
      (r, i) => (under[i] ? { ...r, x: r.x + 30, y: r.y + 30 } : r),
    ),
    (i) => ({
      op: 'style',
      sources: [
        ...items.filter((x) => x.kind !== 'tag').map((x) => ({ itemId: x.id, relation: 'style' as const })),
        ...(under[i] ? [{ itemId: under[i]!.id, relation: 'source' as const }] : []),
      ],
      tags: [],
    }),
    requests.map((r, i) => `${i + 1}. fidelity ${r.fidelity}${under[i] ? ' · restyle item under path' : ''}`).join('\n'),
  );
}

// ------------------------------------------------------------------ process 7

export async function runStamp(pos: Point) {
  const p = S().page();
  const { prompt, weights } = composeStampPrompt(pos, localTagsOf(p.items), p.globalTags); // stamp_prompt
  if (!prompt.trim()) throw new Error('A prompt stamp needs global tags or local tags nearby.');
  await runModel1(
    'Prompt stamp',
    [buildStampRequest(prompt)],
    [rectAround(pos, 200)],
    () => ({ op: 'stamp', sources: [], tags: weightsToTags(weights), prompt }),
    prompt,
  );
}

// ------------------------------------------------------------------ process 8

export async function runLens(region: Rect) {
  const all = pageItems();
  const covered = all.filter(
    (i) =>
      i.kind !== 'tag' &&
      !(i.kind === 'image' && i.status !== 'ready') &&
      i.x < region.x + region.w &&
      i.x + i.w > region.x &&
      i.y < region.y + region.h &&
      i.y + i.h > region.y,
  );
  if (!covered.length) throw new Error('The lens does not cover any content.');
  const png = await renderRegionPng(covered, region);
  const p = S().page();
  const weights = computeTagWeights([center(region)], localTagsOf(p.items), p.globalTags)[0];
  const request = buildLensRequest({ png }, weights); // lens_request
  await runModel1(
    'Remix lens',
    [request],
    [region],
    () => ({
      op: 'lens',
      sources: covered.map((c) => ({ itemId: c.id, relation: 'source' })),
      tags: weightsToTags(weights),
      prompt: request.prompt,
    }),
    request.prompt || '(no tags nearby)',
  );
}

// ------------------------------------------------------------------ process 9

/** human select of source_parts: crop a region of the canvas into the parts tray. */
export async function cropRegion(region: Rect) {
  const covered = pageItems().filter(
    (i) =>
      i.kind !== 'tag' &&
      !(i.kind === 'image' && i.status !== 'ready') &&
      i.x < region.x + region.w &&
      i.x + i.w > region.x &&
      i.y < region.y + region.h &&
      i.y + i.h > region.y,
  );
  if (!covered.length) throw new Error('Nothing to crop here.');
  const png = await renderRegionPng(covered, region, 512);
  const crop: Crop = { id: uid('crop'), png, w: region.w, h: region.h, sourceItemIds: covered.map((c) => c.id) };
  S().addCrop(crop);
}

export async function runRemix(compositePng: string, parts: Crop[]) {
  const request = buildRemixRequest(compositePng); // remix_request
  const sourceIds = [...new Set(parts.flatMap((p) => p.sourceItemIds))];
  const srcItems = pageItems().filter((i) => sourceIds.includes(i.id));
  let target: Rect;
  if (srcItems.length) {
    const b = bbox(srcItems);
    target = { x: b.x + b.w + 60, y: b.y, w: 260, h: 260 };
  } else {
    const v = S().view;
    target = { x: v.x + 300, y: v.y + 200, w: 260, h: 260 };
  }
  await runModel1('Recompose & remix', [request], [target], () => ({
    op: 'remix',
    sources: sourceIds.filter((id) => pageItems().some((i) => i.id === id)).map((id) => ({ itemId: id, relation: 'part' })),
    tags: [],
  }));
}

// ------------------------------------------------------------------ process 10

/** tool compose → redraw_request, model_1 modify → generated_sketch (new version, earlier rounds kept). */
export async function runRedraw(id: string) {
  const item = pageItems().find((i) => i.id === id) as ImageItem | undefined;
  if (!item || item.kind !== 'image') return;
  const overlay = item.versions?.[item.versionIndex ?? 0]?.overlay ?? [];
  if (!overlay.length) throw new Error('Draw your changes over the sketch first.');
  const png = await renderRegionPng([item], { x: item.x, y: item.y, w: item.w, h: item.h });
  const request = buildRedrawRequest(png, currentSvg(item));
  S().updateItem(id, { busy: 'Revising…' } as Partial<ImageItem>);
  const act = S().startActivity('Refine sketch');
  try {
    const svg = await model1(request);
    const cur = pageItems().find((i) => i.id === id) as ImageItem;
    const versions = [...(cur.versions ?? [{ svg: cur.svg!, overlay: [] }]), { svg, overlay: [] }];
    S().updateItem(id, { busy: undefined, svg, src: svgDataUrl(svg), versions, versionIndex: versions.length - 1 } as Partial<ImageItem>);
    S().endActivity(act);
    S().commit('refine sketch');
  } catch (e) {
    S().updateItem(id, { busy: undefined } as Partial<ImageItem>);
    S().endActivity(act, (e as Error).message);
  }
}

// ------------------------------------------------------------------ process 13

export async function runExpand() {
  const p = S().page();
  const act = S().startActivity('Elaborate intent (LLM)');
  try {
    const augmented = await model2Expand(
      p.globalTags.map((g) => g.text),
      localTagsOf(p.items).map((t) => t.text),
    );
    S().set('augmentedPrompt', augmented);
    S().endActivity(act);
  } catch (e) {
    S().endActivity(act, (e as Error).message);
  }
}

// ------------------------------------------------------------------ process 14

export async function runAnalyze(id: string) {
  const item = pageItems().find((i) => i.id === id);
  if (!item || item.kind !== 'image') return;
  const png = await renderRegionPng([{ ...item, versions: item.versions?.map((v) => ({ ...v, overlay: [] })) }], item, 768);
  S().updateItem(id, { busy: 'Analyzing…' } as Partial<ImageItem>);
  const act = S().startActivity('Analyze sketch (VLM)');
  try {
    const analysis = await model3Extract(png);
    S().updateItem(id, { busy: undefined, analysis } as Partial<ImageItem>);
    S().endActivity(act);
  } catch (e) {
    S().updateItem(id, { busy: undefined } as Partial<ImageItem>);
    S().endActivity(act, (e as Error).message);
  }
}
