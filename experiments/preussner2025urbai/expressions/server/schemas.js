// Fixed vocabularies and validators for the categorical / record representations in design.json.

// challenges_1: label categorical — values from a fixed set
export const CHALLENGE_CATEGORIES = [
  'Lack of greenery',
  'Lack of shade',
  'No places to sit',
  'Unsafe crossing',
  'Car-dominated space',
  'Poor lighting',
  'Accessibility barriers',
  'Poor cycling infrastructure',
  'Litter and maintenance',
  'Noise',
  'Flooding or poor drainage',
  'No space for play',
  'Unused or empty space',
  'Lack of identity or character',
];

// feedback_indicators_*: evaluation categorical — one level per indicator
export const INDICATORS = [
  'Greenery',
  'Safety',
  'Accessibility',
  'Social use',
  'Feasibility',
  'Fit with brief',
];
export const INDICATOR_LEVELS = ['improves', 'neutral', 'worsens', 'not applicable'];

// need_categories_1: label categorical
export const NEED_CATEGORIES = [
  'Nature & greenery',
  'Mobility & safety',
  'Rest & social life',
  'Play & sport',
  'Accessibility',
  'Climate & water',
  'Culture & identity',
];

// reaction_1: evaluation categorical
export const REACTIONS = ['support', 'love', 'unsure', 'oppose'];

const norm = (s) => String(s ?? '').trim().toLowerCase();

function matchFrom(set, value) {
  const v = norm(value);
  return set.find((c) => norm(c) === v) ?? null;
}

export function validateChallenges(out) {
  const list = Array.isArray(out?.challenges) ? out.challenges : null;
  if (!list) throw new Error('challenges: expected {challenges: [...]}');
  const seen = new Set();
  const result = [];
  for (const item of list) {
    const category = matchFrom(CHALLENGE_CATEGORIES, item?.category);
    if (!category || seen.has(category)) continue; // enforce fixed set, no duplicates
    seen.add(category);
    result.push({ category, note: String(item?.note ?? '').slice(0, 240) });
  }
  if (result.length === 0) throw new Error('challenges: no valid categories returned');
  return result.slice(0, 8);
}

export function validateRatings(ratings, challenges) {
  const out = {};
  for (const c of challenges) {
    const r = Number(ratings?.[c.category]);
    out[c.category] = Number.isFinite(r) ? Math.max(0, Math.min(5, Math.round(r))) : 0;
  }
  return out;
}

export function validateRegion(r) {
  const nums = ['x', 'y', 'w', 'h'].map((k) => Number(r?.[k]));
  if (nums.some((n) => !Number.isFinite(n))) throw new Error('edit_region: x, y, w, h required');
  let [x, y, w, h] = nums;
  x = Math.max(0, Math.min(1, x));
  y = Math.max(0, Math.min(1, y));
  w = Math.max(0, Math.min(1 - x, w));
  h = Math.max(0, Math.min(1 - y, h));
  if (w < 0.02 || h < 0.02) throw new Error('edit_region: region is too small');
  return { x, y, w, h };
}

export function validateIndicators(out) {
  const list = Array.isArray(out?.indicators) ? out.indicators : null;
  if (!list) throw new Error('feedback_indicators: expected {indicators: [...]}');
  const byName = new Map();
  for (const item of list) {
    const indicator = matchFrom(INDICATORS, item?.indicator);
    const level = matchFrom(INDICATOR_LEVELS, item?.level);
    if (indicator && level) byName.set(indicator, { indicator, level, reason: String(item?.reason ?? '').slice(0, 240) });
  }
  const missing = INDICATORS.filter((i) => !byName.has(i));
  if (missing.length) throw new Error(`feedback_indicators: missing ${missing.join(', ')}`);
  return INDICATORS.map((i) => byName.get(i));
}

export function validateSuggestions(out) {
  const list = Array.isArray(out?.suggestions) ? out.suggestions : null;
  if (!list) throw new Error('improvement_suggestions: expected {suggestions: [...]}');
  const clean = list.map((s) => String(typeof s === 'string' ? s : s?.text ?? '').trim()).filter(Boolean);
  if (clean.length < 1) throw new Error('improvement_suggestions: empty');
  return clean.slice(0, 5).map((s) => s.slice(0, 300));
}

export function validateNeedAssignments(out, ids) {
  const list = Array.isArray(out?.assignments) ? out.assignments : null;
  if (!list) throw new Error('need_categories: expected {assignments: [...]}');
  const result = {};
  for (const a of list) {
    if (!ids.includes(a?.id)) continue;
    const cats = [...new Set((a.categories ?? []).map((c) => matchFrom(NEED_CATEGORIES, c)).filter(Boolean))];
    if (cats.length) result[a.id] = cats.slice(0, 3);
  }
  const missing = ids.filter((id) => !result[id]);
  if (missing.length) throw new Error(`need_categories: missing ideas ${missing.join(', ')}`);
  return result;
}

export function validateSubmission(body) {
  const title = String(body?.title ?? '').trim();
  const description = String(body?.description ?? '').trim();
  const author = String(body?.author ?? '').trim() || 'Anonymous';
  if (!title) throw new Error('submission: title is required');
  if (title.length > 120) throw new Error('submission: title is too long');
  if (!description) throw new Error('submission: description is required');
  return { title, description: description.slice(0, 2000), author: author.slice(0, 60) };
}

// Strip anything executable or external from model-generated SVG.
export function sanitizeSvg(svg) {
  let s = String(svg ?? '');
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('proposal: model did not return an <svg> element');
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(".*?"|'.*?')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  return s;
}
