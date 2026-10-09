// Validation of human inputs and generative outputs.
import { THEMES, PRESETS, heritageKnowledge } from './content.js';

export class ValidationError extends Error {}

/** scene_settings: { theme, style, timeOfDay, weather } — each from a fixed set. */
export function validateSceneSettings(s) {
  if (!s || typeof s !== 'object') throw new ValidationError('scene_settings missing');
  if (!(s.theme in THEMES)) throw new ValidationError(`Unknown theme: ${s.theme}`);
  for (const key of Object.keys(PRESETS)) {
    if (!PRESETS[key].includes(s[key])) throw new ValidationError(`Invalid ${key}: ${s[key]}`);
  }
  return { theme: s.theme, style: s.style, timeOfDay: s.timeOfDay, weather: s.weather };
}

export function validateText(value, name, max = 1500) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${name} is empty`);
  if (value.length > max) throw new ValidationError(`${name} is longer than ${max} characters`);
  return value.trim();
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termRe = term => new RegExp(`(^|[^a-z])${escapeRe(term.toLowerCase())}([^a-z]|$)`, 'i');

/** Return the forbidden terms (with rule id) that appear in the text. */
export function findViolations(text, rules) {
  const hits = [];
  for (const r of rules) for (const t of r.forbiddenTerms) if (termRe(t).test(text)) hits.push({ rule: r.id, term: t });
  return hits;
}

/** Deterministic last resort: drop sentences/clauses that contain a forbidden term. */
export function stripViolations(text, rules) {
  const parts = text.split(/(?<=[.;,])\s+/);
  const kept = parts.filter(p => findViolations(p, rules).length === 0);
  return kept.join(' ').replace(/[,;]\s*$/, '.').trim();
}

/** Keep only matched ids that exist in heritage_knowledge. */
export function validMatchIds(ids) {
  const known = new Set(heritageKnowledge.map(k => k.id));
  return [...new Set((ids || []).filter(id => known.has(id)))];
}

// ---- SVG fragment sanitising for model_2 output -------------------------------------------
const ALLOWED_TAGS = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'linearGradient', 'radialGradient', 'stop', 'defs', 'filter', 'feGaussianBlur', 'feTurbulence',
  'feDisplacementMap', 'feColorMatrix', 'feBlend', 'feOffset', 'feMerge', 'feMergeNode']);
const ALLOWED_ATTRS = new Set(['id', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'opacity', 'fill-opacity', 'stroke-opacity', 'transform', 'offset', 'stop-color',
  'stop-opacity', 'gradientUnits', 'gradientTransform', 'fx', 'fy', 'filter', 'stdDeviation',
  'baseFrequency', 'numOctaves', 'seed', 'type', 'scale', 'in', 'in2', 'result', 'mode', 'values',
  'dx', 'dy', 'fill-rule', 'clip-rule', 'xChannelSelector', 'yChannelSelector']);

/**
 * Whitelist-based sanitizer for SVG fragments produced by the model. Unknown tags are dropped
 * (with their content), unknown attributes removed, url() references limited to local ids.
 */
export function sanitizeSvgFragment(src) {
  if (typeof src !== 'string') return '';
  let s = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  // drop disallowed elements with content
  s = s.replace(/<([a-zA-Z][\w:-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/g, (m, tag) => (ALLOWED_TAGS.has(tag) ? m : ''));
  const out = [];
  const tagRe = /<\/?([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tagRe.exec(s))) {
    const [full, tag, rawAttrs, selfClose] = m;
    if (!ALLOWED_TAGS.has(tag)) continue;
    if (full.startsWith('</')) { out.push(`</${tag}>`); continue; }
    const attrs = [];
    const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = attrRe.exec(rawAttrs))) {
      const name = a[1];
      const val = (a[3] ?? a[4] ?? '').replace(/[<>"]/g, '');
      if (!ALLOWED_ATTRS.has(name)) continue;
      if (/url\(/i.test(val) && !/^url\(#[\w-]+\)$/.test(val.trim())) continue;
      if (/javascript:|expression\(/i.test(val)) continue;
      attrs.push(`${name}="${val}"`);
    }
    out.push(`<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}${selfClose ? '/' : ''}>`);
  }
  return out.join('');
}

export function safeColor(c, fallback) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c.trim()) ? c.trim() : fallback;
}
