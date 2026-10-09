// Validation of every generative / model output against the design's representation descriptions.
// Constraints (fixed category sets, counts) are enforced here, not only in prompts.

export const CHALLENGE_CATEGORIES = [
  'lack_of_seating', 'lack_of_greenery', 'heat_and_shade', 'traffic_safety', 'accessibility',
  'lighting_and_safety', 'cleanliness', 'lack_of_play', 'cycling_and_walking', 'water_and_drainage',
  'noise', 'other',
];

export const FEEDBACK_DIMENSIONS = ['city_requirements', 'feasibility', 'cost', 'climate_impact'];
export const FEEDBACK_LEVELS = ['good', 'medium', 'poor'];

export const NEED_CATEGORIES = [
  'seating', 'greenery', 'shade', 'play', 'safe_mobility', 'lighting', 'water', 'culture_and_gathering', 'other',
];

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function fail(msg) { throw Object.assign(new Error('Invalid model output: ' + msg), { status: 502 }); }

/** challenges: potential problems identified at the location — (label categorical)* */
export function validateChallenges(out) {
  const list = Array.isArray(out?.challenges) ? out.challenges : fail('challenges missing');
  const seen = new Set();
  const res = [];
  for (const c of list) {
    const label = str(c?.label, 80);
    if (!label) continue;
    const category = CHALLENGE_CATEGORIES.includes(c?.category) ? c.category : 'other';
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    res.push({ id: `c${res.length + 1}`, label, category, description: str(c?.description, 240) });
    if (res.length === 6) break;
  }
  if (res.length < 2) fail('fewer than 2 challenges');
  return res;
}

/** feedback_indicators: ratings for city requirements, feasibility, cost, and climate impact */
export function validateFeedback(out) {
  const list = Array.isArray(out?.feedback_indicators) ? out.feedback_indicators : fail('feedback_indicators missing');
  return FEEDBACK_DIMENSIONS.map((dimension) => {
    const f = list.find((x) => x?.dimension === dimension);
    if (!f) fail(`missing dimension ${dimension}`);
    if (!FEEDBACK_LEVELS.includes(f.level)) fail(`bad level for ${dimension}`);
    return { dimension, level: f.level, reason: str(f.reason, 240) };
  });
}

/** improvement_suggestions: suggestions for improving the proposal — (artifact language)* */
export function validateSuggestions(out) {
  const list = Array.isArray(out?.improvement_suggestions) ? out.improvement_suggestions : fail('improvement_suggestions missing');
  const res = list.map((s) => str(typeof s === 'string' ? s : s?.text, 200)).filter(Boolean).slice(0, 4);
  if (!res.length) fail('no suggestions');
  return res;
}

/** need_categories: common-need groups that proposals are clustered into */
export function validateAssignments(out, ids) {
  const list = Array.isArray(out?.assignments) ? out.assignments : fail('assignments missing');
  const map = {};
  for (const a of list) {
    if (ids.includes(a?.id)) map[a.id] = NEED_CATEGORIES.includes(a.need) ? a.need : 'other';
  }
  for (const id of ids) if (!map[id]) map[id] = 'other';
  return map;
}

// ---- model modify: the model returns drawing primitives; we sanitize and render them ourselves ----
const SHAPES = ['rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path', 'line'];
const ATTRS = ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'points', 'd', 'x1', 'y1', 'x2', 'y2',
  'fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin'];
const SAFE_VALUE = /^[#a-zA-Z0-9.,\s\-%]*$/;

export function validateDrawing(out) {
  const els = Array.isArray(out?.elements) ? out.elements : fail('elements missing');
  const clean = [];
  for (const el of els.slice(0, 400)) {
    if (!SHAPES.includes(el?.type)) continue;
    const attrs = {};
    for (const [k, v] of Object.entries(el.attrs || el)) {
      if (!ATTRS.includes(k)) continue;
      const s = String(v);
      if (s.length > 4000 || !SAFE_VALUE.test(s) || /url|javascript/i.test(s)) continue;
      attrs[k] = s;
    }
    clean.push({ type: el.type, attrs });
  }
  if (!clean.length) fail('no drawable elements');
  return { elements: clean, caption: str(out.caption, 200) };
}

export function drawingToSvg({ elements }, width, height) {
  const body = elements
    .map(({ type, attrs }) => `<${type} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`)
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

// ---- human inputs ----
export function validateRegion(r) {
  if (r == null) return null;
  const n = (v) => Math.min(1, Math.max(0, Number(v)));
  const reg = { x: n(r.x), y: n(r.y), w: n(r.w), h: n(r.h) };
  if (!(reg.w > 0.02 && reg.h > 0.02)) throw Object.assign(new Error('Edit region too small'), { status: 400 });
  reg.w = Math.min(reg.w, 1 - reg.x);
  reg.h = Math.min(reg.h, 1 - reg.y);
  return reg;
}

export function validateRatings(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((r) => ({ challenge_id: str(r?.challenge_id, 10), label: str(r?.label, 80), rating: Math.round(Number(r?.rating)) }))
    .filter((r) => r.label && r.rating >= 1 && r.rating <= 5);
}
