// Validation of human inputs and generative (model) outputs.

export const STYLES = ['flat illustration', 'line art', 'isometric', 'geometric abstract', 'architectural sketch', 'poster'];
export const ASPECTS = { '1:1': [800, 800], '4:3': [800, 600], '3:4': [600, 800], '16:9': [960, 540] };
export const DETAILS = ['low', 'medium', 'high'];

export class ValidationError extends Error {}

const str = (v, name, { max = 2000, required = true } = {}) => {
  if (v == null || v === '') {
    if (required) throw new ValidationError(`${name} is required`);
    return '';
  }
  if (typeof v !== 'string') throw new ValidationError(`${name} must be text`);
  const t = v.trim();
  if (required && !t) throw new ValidationError(`${name} is required`);
  if (t.length > max) throw new ValidationError(`${name} is too long (max ${max} characters)`);
  return t;
};

export const validateText = str;

/** generation_settings: instruction record */
export function validateGenerationSettings(s = {}) {
  const count = Number(s.count ?? 4);
  if (!Number.isInteger(count) || count < 1 || count > 6) throw new ValidationError('count must be an integer 1–6');
  const style = s.style ?? STYLES[0];
  if (!STYLES.includes(style)) throw new ValidationError(`style must be one of: ${STYLES.join(', ')}`);
  const aspectRatio = s.aspectRatio ?? '1:1';
  if (!(aspectRatio in ASPECTS)) throw new ValidationError(`aspectRatio must be one of: ${Object.keys(ASPECTS).join(', ')}`);
  const detail = s.detail ?? 'medium';
  if (!DETAILS.includes(detail)) throw new ValidationError(`detail must be one of: ${DETAILS.join(', ')}`);
  const palette = str(s.palette, 'palette', { max: 200, required: false });
  return { count, style, aspectRatio, detail, palette };
}

/** image_weight: instruction numeric in [0, 1] */
export function validateImageWeight(w) {
  const n = Number(w);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new ValidationError('image weight must be a number between 0 and 1');
  return n;
}

/** reference_image: data URL of an image */
export function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') throw new ValidationError('reference image is required');
  const m = /^data:(image\/(png|jpeg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new ValidationError('reference image must be a PNG, JPEG, WebP, GIF or SVG');
  const data = Buffer.from(m[3], 'base64');
  if (data.length > 8 * 1024 * 1024) throw new ValidationError('reference image is larger than 8 MB');
  const ext = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif', 'svg+xml': 'svg' }[m[2]];
  return { mime: m[1], ext, data };
}

/** region: selection spatial — rectangle inside the render's viewBox */
export function validateRegion(r, viewBox) {
  if (!r || typeof r !== 'object') throw new ValidationError('region is required');
  const out = {};
  for (const k of ['x', 'y', 'width', 'height']) {
    const n = Number(r[k]);
    if (!Number.isFinite(n)) throw new ValidationError(`region.${k} must be a number`);
    out[k] = Math.round(n * 10) / 10;
  }
  if (out.width <= 0 || out.height <= 0) throw new ValidationError('region must have a positive size');
  if (viewBox) {
    const [vx, vy, vw, vh] = viewBox;
    out.x = Math.max(vx, out.x);
    out.y = Math.max(vy, out.y);
    out.width = Math.min(out.width, vx + vw - out.x);
    out.height = Math.min(out.height, vy + vh - out.y);
    if (out.width <= 0 || out.height <= 0) throw new ValidationError('region lies outside the image');
  }
  return out;
}

/** Read the viewBox of an SVG string. */
export function getViewBox(svg) {
  const m = /<svg\b[^>]*\bviewBox\s*=\s*["']([^"']+)["']/i.exec(svg);
  if (m) {
    const nums = m[1].trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) return nums;
  }
  const w = /<svg\b[^>]*\bwidth\s*=\s*["']([\d.]+)/i.exec(svg);
  const h = /<svg\b[^>]*\bheight\s*=\s*["']([\d.]+)/i.exec(svg);
  if (w && h) return [0, 0, Number(w[1]), Number(h[1])];
  return null;
}

/**
 * Validate and sanitize a model-generated SVG (artifact visual).
 * Removes scripts, event handlers, foreignObject and external references.
 */
export function sanitizeSvg(raw, fallbackViewBox) {
  if (typeof raw !== 'string') throw new ValidationError('model did not return an SVG');
  const start = raw.search(/<svg\b/i);
  const end = raw.toLowerCase().lastIndexOf('</svg>');
  if (start === -1 || end === -1 || end < start) throw new ValidationError('model output is not a complete SVG');
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href\s*=\s*["'])\s*(?!#|data:image\/)[^"']*(["'])/gi, '$1#$2')
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
  if (!/xmlns\s*=/.test(svg.slice(0, svg.indexOf('>')))) svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!getViewBox(svg)) {
    if (!fallbackViewBox) throw new ValidationError('SVG has no viewBox');
    svg = svg.replace(/<svg\b/i, `<svg viewBox="${fallbackViewBox.join(' ')}"`);
  }
  if (svg.length < 80) throw new ValidationError('SVG is empty');
  if (svg.length > 400000) throw new ValidationError('SVG is too large');
  return svg;
}
