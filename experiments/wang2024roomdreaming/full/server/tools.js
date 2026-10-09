// @ts-check
// Deterministic "tool" actor: prompt composition, preference-based sampling,
// parsing and validation of model output.

export const SEGMENT_LABELS = [
  'wall', 'floor', 'ceiling', 'window', 'door', 'cabinet', 'bed', 'sofa', 'chair',
  'table', 'shelf', 'lamp', 'rug', 'curtain', 'plant', 'artwork', 'fireplace', 'appliance', 'other',
];
export const STRUCTURAL_LABELS = ['wall', 'floor', 'ceiling', 'window', 'door', 'fireplace'];
export const DEPTH_ROWS = 12;
export const DEPTH_COLS = 16;

export const DEFAULT_CONTROLS = Object.freeze({ adherence: 0.7, newRatio: 1, batchSize: 4 });

/** Extract the first JSON object from model text (handles ```json fences). */
export function parseJsonFromText(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));

/** Validate segmentation_map: labels from the fixed set, polygons ≥3 normalized points. */
export function validateSegmentation(raw) {
  const list = Array.isArray(raw?.segments) ? raw.segments : [];
  const segments = [];
  for (const s of list) {
    let label = String(s?.label || '').toLowerCase().trim();
    if (!SEGMENT_LABELS.includes(label)) {
      label = SEGMENT_LABELS.find((l) => label.includes(l)) || 'other';
    }
    const pts = Array.isArray(s?.polygon) ? s.polygon : [];
    const polygon = pts
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map((p) => [clamp01(p[0]), clamp01(p[1])]);
    if (polygon.length >= 3) segments.push({ label, polygon });
  }
  if (!segments.length) throw new Error('segmentation contained no valid segments');
  return { segments };
}

/** Validate depth_map: a DEPTH_ROWS × DEPTH_COLS grid in [0,1]; resample if the model gave another size. */
export function validateDepth(raw) {
  const grid = Array.isArray(raw?.values) ? raw.values.filter(Array.isArray) : [];
  if (!grid.length || !grid[0].length) throw new Error('depth map is empty');
  const values = [];
  for (let r = 0; r < DEPTH_ROWS; r++) {
    const src = grid[Math.min(grid.length - 1, Math.floor((r * grid.length) / DEPTH_ROWS))];
    const row = [];
    for (let c = 0; c < DEPTH_COLS; c++) {
      row.push(clamp01(src[Math.min(src.length - 1, Math.floor((c * src.length) / DEPTH_COLS))]));
    }
    values.push(row);
  }
  return { rows: DEPTH_ROWS, cols: DEPTH_COLS, values };
}

/** Validate controls record. */
export function validateControls(raw) {
  return {
    adherence: clamp01(raw?.adherence ?? DEFAULT_CONTROLS.adherence),
    newRatio: clamp01(raw?.newRatio ?? DEFAULT_CONTROLS.newRatio),
    batchSize: Math.min(8, Math.max(1, Math.round(Number(raw?.batchSize) || DEFAULT_CONTROLS.batchSize))),
  };
}

/** Validate new_directions: short distinct phrases. */
export function validateDirections(raw, wanted) {
  const list = Array.isArray(raw?.directions) ? raw.directions : [];
  const seen = new Set();
  const out = [];
  for (const d of list) {
    const t = String(d || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  }
  if (out.length < Math.min(1, wanted)) throw new Error('language model returned no directions');
  return out.slice(0, Math.max(wanted, 1));
}

/**
 * tool expand: preferred_prompts_1 + liked_bookmarked_1 -> preferred_prompts_2.
 * Keeps one entry per design; weight 1 for a like, 2 for a bookmark, 3 for both.
 * @param {{designId:string,prompt:string,direction?:string,weight:number}[]} preferred
 * @param {Record<string,{liked:boolean,bookmarked:boolean}>} likedBookmarked
 * @param {{id:string,prompt:string,direction?:string}[]} designs
 */
export function expandPreferred(preferred, likedBookmarked, designs) {
  const byId = new Map(designs.map((d) => [d.id, d]));
  const next = preferred.filter((p) => !(p.designId in likedBookmarked));
  for (const [designId, sel] of Object.entries(likedBookmarked)) {
    const weight = (sel.liked ? 1 : 0) + (sel.bookmarked ? 2 : 0);
    const d = byId.get(designId);
    if (weight > 0 && d) next.push({ designId, prompt: d.prompt, direction: d.direction || d.prompt, weight });
  }
  return next;
}

/** Weighted sampling without replacement (falls back to with-replacement when the pool is small). */
export function sampleWeighted(items, n, rand = Math.random) {
  const out = [];
  let pool = [...items];
  while (out.length < n && items.length) {
    if (!pool.length) pool = [...items];
    const total = pool.reduce((s, p) => s + p.weight, 0);
    let r = rand() * total;
    let i = 0;
    for (; i < pool.length - 1; i++) { r -= pool[i].weight; if (r <= 0) break; }
    out.push(pool[i]);
    pool.splice(i, 1);
  }
  return out;
}

export function adherencePhrase(adherence) {
  if (adherence >= 0.8) return 'keep the existing room layout, walls, windows and furniture placement exactly';
  if (adherence >= 0.5) return 'keep the room architecture (walls, floor, windows, doors) but furniture may change';
  if (adherence >= 0.25) return 'loosely follow the room architecture; furniture and finishes are free';
  return 'use the room only as rough inspiration for the space';
}

/**
 * tool compose: requirements + controls + preferred_prompts + new_directions -> image_prompts.
 * share newRatio of the batch comes from new directions, the rest from sampled preferred prompts.
 */
export function composeImagePrompts({ requirements, controls, preferredPrompts, newDirections, rand = Math.random }) {
  const n = controls.batchSize;
  let nNew = preferredPrompts.length ? Math.round(n * controls.newRatio) : n;
  if (!newDirections.length) nNew = 0;
  const nPref = n - nNew;
  const req = requirements.trim();
  const tail = `photorealistic interior photograph, ${adherencePhrase(controls.adherence)}`;
  const prompts = [];
  for (let i = 0; i < nNew; i++) {
    const direction = newDirections[i % newDirections.length];
    prompts.push({ source: 'new', direction, text: [direction, req, tail].filter(Boolean).join('; ') });
  }
  for (const p of sampleWeighted(preferredPrompts, nPref, rand)) {
    // Re-use the design direction behind the preferred image; re-apply current requirements and adherence.
    const base = p.direction || p.prompt;
    prompts.push({ source: 'preferred', direction: base, from: p.designId, text: [base, req, tail].filter(Boolean).join('; ') });
  }
  return prompts;
}

/** Validate and sanitize model_4's SVG output. */
export function sanitizeSvg(text) {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('image model returned no SVG');
  let svg = m[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/viewBox/i.test(svg.slice(0, 300))) throw new Error('SVG has no viewBox');
  if ((svg.match(/<(path|rect|polygon|ellipse|circle|line|polyline)\b/gi) || []).length < 8) {
    throw new Error('SVG too sparse to be a room rendering');
  }
  return svg;
}
