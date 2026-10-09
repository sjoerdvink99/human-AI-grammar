// [model compose]~ : (room_1 + images_1*) -> composite_image_1
// One prompt, built only from room_1 and images_1. The model returns a layout
// plus a vector background; we validate it and assemble one self-contained SVG.
import { callModel, extractJson } from './model.js';
import { imageDataUri } from './library.js';

export const CANVAS = { width: 1024, height: 768 };

export function buildComposePrompt(room, images) {
  const pictures = images.map(i => ({ id: i.id, title: i.title, tags: i.tags, aspect: +(i.width / i.height).toFixed(3) }));
  return `You are composing one illustrated scene for a group storytelling room.
The people in the room picked some pictures. Combine ALL of them into a single coherent scene
that invites people to tell a story about it.

Room:
${JSON.stringify({ name: room.name, theme: room.theme || null, participants: room.participants.length }, null, 2)}

Selected pictures (each must appear exactly once):
${JSON.stringify(pictures, null, 2)}

Canvas: ${CANVAS.width} x ${CANVAS.height} SVG user units, origin top-left.

Return ONLY a JSON object, no prose, with this shape:
{
  "title": "short scene title (max 60 chars)",
  "caption": "one sentence describing the scene, child-friendly, max 160 chars",
  "background": "<SVG elements only: rect, circle, ellipse, path, polygon, polyline, line, g, defs, linearGradient, radialGradient, stop. Draw a setting (sky, ground, water, indoors...) that fits the pictures and theme. No text, no images, no scripts, no style attributes, no outer <svg> tag.>",
  "placements": [
    { "imageId": "<id>", "x": <left>, "y": <top>, "width": <rendered width>, "rotation": <degrees -30..30>, "z": <stacking order, higher = in front> }
  ]
}
Rules: every selected picture id appears exactly once in placements; use the aspect ratio
(height = width / aspect) to keep pictures inside the canvas; make sizes plausible relative to
each other (a castle larger than a cat, a moon in the sky); avoid covering pictures completely.`;
}

/** Validate the model's composition against images_1. Throws with a readable reason. */
export function validateComposition(raw, images) {
  if (!raw || typeof raw !== 'object') throw new Error('Composition is not an object');
  const ids = new Set(images.map(i => i.id));
  const placements = Array.isArray(raw.placements) ? raw.placements : [];
  const seen = new Set();
  const clean = [];
  for (const p of placements) {
    if (!p || !ids.has(p.imageId) || seen.has(p.imageId)) continue;
    seen.add(p.imageId);
    const img = images.find(i => i.id === p.imageId);
    const aspect = img.width / img.height;
    let width = clamp(num(p.width, 200), 40, CANVAS.width);
    let height = width / aspect;
    if (height > CANVAS.height) { height = CANVAS.height; width = height * aspect; }
    clean.push({
      imageId: p.imageId,
      x: clamp(num(p.x, 0), -width * 0.25, CANVAS.width - width * 0.75),
      y: clamp(num(p.y, 0), -height * 0.25, CANVAS.height - height * 0.75),
      width: round(width), height: round(height),
      rotation: clamp(num(p.rotation, 0), -30, 30),
      z: num(p.z, clean.length),
    });
  }
  const missing = [...ids].filter(id => !seen.has(id));
  if (missing.length) throw new Error(`Composition is missing pictures: ${missing.join(', ')}`);
  clean.sort((a, b) => a.z - b.z);
  return {
    title: String(raw.title || 'Our scene').slice(0, 60),
    caption: String(raw.caption || '').slice(0, 160),
    background: sanitizeSvgFragment(String(raw.background || '')),
    placements: clean,
  };
}

const ALLOWED_TAGS = new Set(['rect', 'circle', 'ellipse', 'path', 'polygon', 'polyline', 'line', 'g', 'defs', 'lineargradient', 'radialgradient', 'stop']);
const ALLOWED_ATTRS = new Set(['x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'd', 'points', 'x1', 'y1', 'x2', 'y2',
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'opacity',
  'transform', 'id', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform', 'fx', 'fy', 'fill-rule']);
const CASE = { lineargradient: 'linearGradient', radialgradient: 'radialGradient', gradientunits: 'gradientUnits', gradienttransform: 'gradientTransform' };

/** Rebuild an SVG fragment from scratch keeping only whitelisted elements/attributes. */
export function sanitizeSvgFragment(src) {
  const out = [];
  const stack = [];
  const tagRe = /<\s*(\/?)\s*([a-zA-Z][\w:-]*)([^>]*?)(\/?)\s*>/g;
  let m;
  while ((m = tagRe.exec(src))) {
    const [, closing, nameRaw, attrStr, selfClose] = m;
    const name = nameRaw.toLowerCase();
    if (!ALLOWED_TAGS.has(name)) continue;
    const tag = CASE[name] || name;
    if (closing) {
      const idx = stack.lastIndexOf(tag);
      if (idx >= 0) { while (stack.length > idx) out.push(`</${stack.pop()}>`); }
      continue;
    }
    const attrs = [];
    const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = attrRe.exec(attrStr))) {
      const key = a[1].toLowerCase();
      const val = a[3] ?? a[4] ?? '';
      if (!ALLOWED_ATTRS.has(key)) continue;
      if (/[<>]|javascript:|expression\(/i.test(val)) continue;
      if (/url\(/i.test(val) && !/^url\(#[\w-]+\)$/.test(val.trim())) continue;
      attrs.push(`${CASE[key] || key}="${val.replace(/"/g, '&quot;')}"`);
    }
    const open = `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}`;
    if (selfClose) out.push(`${open}/>`);
    else { out.push(`${open}>`); stack.push(tag); }
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('');
}

/** Assemble the composite_image SVG with pictures embedded as data URIs. */
export function assembleSvg(comp, images) {
  const byId = Object.fromEntries(images.map(i => [i.id, i]));
  const pics = comp.placements.map(p => {
    const cx = p.x + p.width / 2, cy = p.y + p.height / 2;
    return `<image href="${imageDataUri(byId[p.imageId])}" x="${round(p.x)}" y="${round(p.y)}" width="${p.width}" height="${p.height}" preserveAspectRatio="xMidYMid meet" transform="rotate(${round(p.rotation)} ${round(cx)} ${round(cy)})"/>`;
  }).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" width="${CANVAS.width}" height="${CANVAS.height}">
<rect width="${CANVAS.width}" height="${CANVAS.height}" fill="#f4f1ea"/>
<g id="background">${comp.background}</g>
<g id="pictures">
${pics}
</g>
</svg>`;
}

/** The [model compose]~ operation. Retries once when the output fails validation. */
export async function composeScene(room, images, { attempts = 2 } = {}) {
  const prompt = buildComposePrompt(room, images);
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const text = await callModel(prompt);
      const comp = validateComposition(extractJson(text), images);
      return { ...comp, svg: assembleSvg(comp, images) };
    } catch (e) { lastErr = e; }
  }
  throw new Error(`Could not compose a valid scene: ${lastErr.message}`);
}

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = v => Math.round(v * 10) / 10;
