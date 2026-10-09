// Process orchestration: each function implements the tool/model tail of one process in the design.
import {
  composeGenerationRequest, composeLensRequest, composeRemixRequest, composeStampPrompt, composeStrokePrompts,
  composeTransformRequests, extractTagWeights, selectionSvg, translateStylePath, translateVariationPath,
  composeComposite, composeEditedSketch, composeRedrawRequest, type Part, type PlacedPart,
} from './compose.ts';
import { intersects, thin } from './geometry.ts';
import { api } from './api.ts';
import { commit, getState, redrawSketch, runJobs, setState, toast, uid, type Job } from './store.ts';
import type { Point, Rect, Sketch } from './types.ts';
import { viewBoxOf } from './svgutil.ts';

const OUT = 150; // default size of sketches placed along paths
const boxAt = (p: Point, size = OUT): Rect => ({ x: p.x - size / 2, y: p.y - size / 2, w: size, h: size });
const fmtW = (w: { tag: string; weight: number }[]) => w.map((x) => `${x.tag} ${Math.round(x.weight * 100)}%`).join(', ');

function guard(fn: () => Promise<unknown> | void) {
  try {
    const r = fn();
    if (r instanceof Promise) r.catch((e) => toast((e as Error).message));
  } catch (e) {
    toast((e as Error).message);
  }
}

// P2 — region → style → generation_request → model_1 generate~ → sketch_canvas
export function runRegionGenerate(source_selection: Rect) {
  guard(async () => {
    const { board, style } = getState();
    const generation_request = composeGenerationRequest(board, source_selection, style);
    setState({ sourceSelection: null });
    await runJobs([{
      box: source_selection, endpoint: 'generate', kind: 'region', request: generation_request,
      process: 'P2 region generate', parents: [], inputs: [`style: ${style}`, 'your strokes in the region'], replaceRect: true,
    }], `generate (${style})`);
  });
}

// P3 — semantic_path → tag_weights* → stroke_prompts* → model_1 generate~ → semantic_canvas
export function runSemanticPath(rawPath: Point[]) {
  guard(async () => {
    const semantic_path = thin(rawPath);
    const { board, sampleCount } = getState();
    if (!board.localTags.length && !board.globalTags.length) throw new Error('Place local tags (or add global tags) before drawing a semantic path.');
    const tag_weights = extractTagWeights(semantic_path, board.localTags, sampleCount);
    const stroke_prompts = composeStrokePrompts(board.globalTags, tag_weights);
    setState({ guide: { tool: 'semantic', points: semantic_path, samples: tag_weights.map((s) => ({ p: s.p, weights: s.weights })) } });
    const jobs: Job[] = tag_weights.map((s, k) => ({
      box: boxAt(s.p), endpoint: 'generate', kind: 'semantic', request: stroke_prompts[k],
      process: 'P3 semantic path', parents: [], inputs: [fmtW(s.weights) || 'no local tags nearby', `global: ${board.globalTags.join(', ') || '—'}`],
    }));
    await runJobs(jobs, 'semantic path');
  });
}

function selectedSketches(): Sketch[] {
  const { board, selection } = getState();
  return board.sketches.filter((s) => selection.includes(s.id) && s.svgId);
}

// P4 — transform_selection + transform_path (+ tags) → transform_requests* → model_1 modify~ → transformed_canvas
export function runTransform(rawPath: Point[]) {
  guard(async () => {
    const transform_selection = selectedSketches();
    const { svg } = selectionSvg(transform_selection, getState().svgs);
    const transform_path = thin(rawPath);
    const { board, sampleCount } = getState();
    if (!board.localTags.length) throw new Error('Transform paths steer toward local tags — place some first.');
    const { samples, requests } = composeTransformRequests(svg, transform_path, board, sampleCount);
    setState({ guide: { tool: 'transform', points: transform_path, samples: samples.map((s) => ({ p: s.p, weights: s.weights })) } });
    await runJobs(requests.map((r, k) => ({
      box: boxAt(samples[k].p), endpoint: 'modify', kind: 'transform', request: r, process: 'P4 transform path',
      parents: transform_selection.map((s) => s.id), inputs: [`toward ${fmtW(r.targets)}`, `strength ${Math.round(r.progress * 100)}%`],
    })), 'transform path');
  });
}

// P5 — variation_selection + variation_path → variation_requests* → model_1 modify~ → variation_canvas
export function runVariation(rawPath: Point[]) {
  guard(async () => {
    const variation_selection = selectedSketches().slice(0, 1);
    const { svg, box } = selectionSvg(variation_selection, getState().svgs);
    const variation_path = thin(rawPath);
    const { samples, requests } = translateVariationPath(svg, box, variation_path, getState().sampleCount);
    setState({ guide: { tool: 'variation', points: variation_path, samples: samples.map((s, k) => ({ p: s.p, note: `Δ ${Math.round(requests[k].degree * 100)}%` })) } });
    await runJobs(requests.map((r, k) => ({
      box: boxAt(samples[k].p), endpoint: 'modify', kind: 'variation', request: r, process: 'P5 variation path',
      parents: variation_selection.map((s) => s.id), inputs: [`variation degree ${Math.round(r.degree * 100)}%`],
    })), 'variation path');
  });
}

// P6 — style_selection + style_path → style_requests* → model_1 modify~ → style_canvas
export function runStyle(rawPath: Point[]) {
  guard(async () => {
    const style_selection = selectedSketches().slice(0, 1);
    const { svg } = selectionSvg(style_selection, getState().svgs);
    const style_path = thin(rawPath);
    const { samples, requests } = translateStylePath(svg, style_path, getState().sampleCount);
    const note = (r: (typeof requests)[number]) => `${r.angularity > 0.5 ? 'angular' : 'smooth'} · ${r.density > 0.5 ? 'dense' : r.density < -0.5 ? 'sparse' : 'medium'}`;
    setState({ guide: { tool: 'style', points: style_path, samples: samples.map((s, k) => ({ p: s.p, note: note(requests[k]) })) } });
    await runJobs(requests.map((r, k) => ({
      box: boxAt(samples[k].p), endpoint: 'modify', kind: 'style', request: r, process: 'P6 style path',
      parents: style_selection.map((s) => s.id),
      inputs: [`angularity ${r.angularity}`, `density ${r.density}`, `intensity ${Math.round(r.intensity * 100)}%`],
    })), 'style path');
  });
}

// P7 — stamp_position → stamp_prompt → model_1 generate~ → stamp_canvas
export function runStamp(stamp_position: Point) {
  guard(async () => {
    const { board } = getState();
    const { weights, request } = composeStampPrompt(board, stamp_position);
    await runJobs([{
      box: boxAt(stamp_position, 130), endpoint: 'generate', kind: 'stamp', request, process: 'P7 stamp',
      parents: [], inputs: [fmtW(weights) || 'no local tags nearby', `global: ${board.globalTags.join(', ') || '—'}`],
    }], 'stamp');
  });
}

// P8 — lens_region → lens_request → model_1 modify~ → lens_canvas
export function runLens(lens_region: Rect) {
  guard(async () => {
    const { board, svgs } = getState();
    const lens_request = composeLensRequest(board, lens_region, svgs);
    const parents = board.sketches.filter((s) => s.svgId && intersects(lens_region, s)).map((s) => s.id);
    await runJobs([{
      box: lens_region, endpoint: 'modify', kind: 'lens', request: lens_request, process: 'P8 lens', parents, replaceRect: true,
      inputs: [`global: ${lens_request.globalTags.join(', ') || '—'}`, ...lens_request.localTags.map((t) => `${t.text} (${t.where})`)],
    }], 'lens');
  });
}

// P9 — source_parts* (human select)
export function addPart(rect: Rect) {
  const { board, parts } = getState();
  const hits = board.sketches.filter((s) => s.svgId && intersects(rect, s));
  if (!hits.length) return toast('Drag the rectangle over part of a generated sketch.');
  const added: Part[] = hits.map((s) => {
    const x0 = Math.max(rect.x, s.x), y0 = Math.max(rect.y, s.y);
    const x1 = Math.min(rect.x + rect.w, s.x + s.w), y1 = Math.min(rect.y + rect.h, s.y + s.h);
    return { id: uid(), sketchId: s.id, crop: { x: (x0 - s.x) / s.w, y: (y0 - s.y) / s.h, w: (x1 - x0) / s.w, h: (y1 - y0) / s.h } };
  });
  setState({ parts: [...parts, ...added] });
}

// P9 — composite (human compose) → remix_request → model_1 modify~ → remixed_canvas
export function runRemix(placed: PlacedPart[]) {
  guard(async () => {
    const { svgs, board, archive } = getState();
    const byId: Record<string, Sketch> = { ...archive };
    for (const s of board.sketches) byId[s.id] = s;
    const composite = composeComposite(placed, svgs, byId);
    const remix_request = composeRemixRequest(composite, placed.length);
    // Place the remix to the right of the right-most source sketch.
    const sources = placed.map((p) => byId[p.sketchId]).filter(Boolean);
    const right = Math.max(...sources.map((s) => s.x + s.w));
    const top = Math.min(...sources.map((s) => s.y));
    setState({ composerOpen: false, parts: [] });
    await runJobs([{
      box: { x: right + 40, y: top, w: 220, h: 220 }, endpoint: 'modify', kind: 'remix', request: remix_request, process: 'P9 remix',
      parents: [...new Set(placed.map((p) => p.sketchId))], inputs: [`${placed.length} parts collaged by you`],
    }], 'remix');
  });
}

// P10 — generated_sketch_2 (human modify) → redraw_request → model_1 modify~ → generated_sketch_1
export function runRedraw(sketchId: string, overlay: Point[][]) {
  guard(async () => {
    const { board, svgs } = getState();
    const s = board.sketches.find((k) => k.id === sketchId);
    if (!s?.svgId) throw new Error('Sketch not found.');
    if (!overlay.length) throw new Error('Draw your edits over the sketch first.');
    const svg = svgs[s.svgId];
    const generated_sketch_2 = composeEditedSketch(svg, overlay, viewBoxOf(svg));
    await redrawSketch(sketchId, composeRedrawRequest(generated_sketch_2));
  });
}

// P13 — global_tags* + local_tags* → model_2 expand~ → augmented_prompt
export function expandTags() {
  guard(async () => {
    const { board } = getState();
    setState({ expanding: true });
    try {
      const { augmentedPrompt } = await api.expand(board.globalTags, board.localTags);
      setState({ augmentedPrompt });
    } finally {
      setState({ expanding: false });
    }
  });
}

// P14 — generated_sketch → model_3 extract → sketch_analysis
export function analyzeSketch(id: string) {
  guard(async () => {
    const { board, svgs } = getState();
    const s = board.sketches.find((k) => k.id === id);
    if (!s?.svgId) throw new Error('Sketch not ready.');
    const setAnalysis = (analysis: string) => setState((st) => ({
      board: { ...st.board, sketches: st.board.sketches.map((k) => (k.id === id ? { ...k, analysis } : k)) },
    }));
    setAnalysis('…analyzing');
    try {
      const { analysis } = await api.analyze(svgs[s.svgId]);
      setAnalysis(analysis);
      commit('analyze sketch');
    } catch (e) {
      setAnalysis('');
      throw e;
    }
  });
}
