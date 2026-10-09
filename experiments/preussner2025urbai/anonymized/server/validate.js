// Validation of human-authored representations.
import { viewBoxOf } from './svg.js';

export const VERDICTS = ['approve', 'revise', 'reject'];               // r15 categories
export const PURPOSES = ['poster', 'logo', 'illustration', 'icon', 'social post', 'packaging', 'other']; // r11.purpose
export const FORMATS = ['square', 'portrait', 'landscape', 'banner'];  // r11.format

// r5 selection spatial: rectangle inside the image viewBox, at least 1% of each side
export function validateRegion(region, svg) {
  const { x, y, width, height } = region || {};
  if (![x, y, width, height].every(n => typeof n === 'number' && Number.isFinite(n))) throw new Error('region needs numeric x, y, width, height');
  const vb = svg ? viewBoxOf(svg) : { x: -Infinity, y: -Infinity, width: Infinity, height: Infinity };
  const x0 = Math.max(x, vb.x), y0 = Math.max(y, vb.y);
  const x1 = Math.min(x + width, vb.x + vb.width), y1 = Math.min(y + height, vb.y + vb.height);
  if (x1 - x0 <= 0 || y1 - y0 <= 0) throw new Error('region is outside the image');
  if (svg && ((x1 - x0) < vb.width * 0.01 || (y1 - y0) < vb.height * 0.01)) throw new Error('region is too small');
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// r4* evaluation numeric: one importance 1..5 (or null = not rated yet) per extracted attribute
export function validateRatings(ratings, attributes) {
  if (!Array.isArray(ratings) || ratings.length !== attributes.length) throw new Error('one rating per attribute is required');
  return attributes.map((a, i) => {
    const imp = ratings[i]?.importance;
    if (imp !== null && !(Number.isInteger(imp) && imp >= 1 && imp <= 5)) throw new Error('importance must be an integer 1–5');
    return { facet: a.facet, value: a.value, importance: imp ?? null };
  });
}

// r11 artifact record: the design specification
export function validateSpec(body) {
  const b = body || {};
  const title = String(b.title || '').trim();
  if (!title) throw new Error('the spec needs a title');
  if (!PURPOSES.includes(b.purpose)) throw new Error('choose a purpose');
  if (!FORMATS.includes(b.format)) throw new Error('choose a format');
  const keyAttributes = (Array.isArray(b.keyAttributes) ? b.keyAttributes : String(b.keyAttributes || '').split(','))
    .map(s => String(s).trim()).filter(Boolean).slice(0, 12);
  return {
    title: title.slice(0, 120),
    purpose: b.purpose,
    audience: String(b.audience || '').trim().slice(0, 300),
    format: b.format,
    keyAttributes,
    notes: String(b.notes || '').trim().slice(0, 1000),
  };
}
