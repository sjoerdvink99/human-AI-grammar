// Validation of the instruction representations before they reach a model step.

export const SIZE_PRESETS = [
  { width: 512, height: 512, label: 'Square 512×512' },
  { width: 768, height: 512, label: 'Landscape 768×512' },
  { width: 512, height: 768, label: 'Portrait 512×768' },
  { width: 768, height: 768, label: 'Large square 768×768' },
];
export const MAX_COUNT = 4;

export class ValidationError extends Error {}

export function validateText(value, name, max = 1000) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${name} is required`);
  if (value.length > max) throw new ValidationError(`${name} is too long (max ${max} characters)`);
  return value.trim();
}

/** generation_settings: image dimensions (from presets) and number of images (1–MAX_COUNT). */
export function validateGenerationSettings(s) {
  if (!s || typeof s !== 'object') throw new ValidationError('generation_settings is required');
  const width = Number(s.width);
  const height = Number(s.height);
  const count = Number(s.count);
  if (!SIZE_PRESETS.some((p) => p.width === width && p.height === height)) {
    throw new ValidationError('Unsupported image dimensions');
  }
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new ValidationError(`Number of images must be 1–${MAX_COUNT}`);
  }
  return { width, height, count };
}

/** image_weight: 0 (loose inspiration) … 1 (follow the reference closely). */
export function validateImageWeight(w) {
  const n = Number(w);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new ValidationError('Image weight must be between 0 and 1');
  return Math.round(n * 100) / 100;
}

const IMAGE_MIME = /^data:(image\/(png|jpeg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/;

/** reference_image: a data URL of an uploaded raster image or SVG, ≤ 8 MB. */
export function validateReferenceImage(dataUrl) {
  if (typeof dataUrl !== 'string') throw new ValidationError('A reference image is required');
  const m = dataUrl.match(IMAGE_MIME);
  if (!m) throw new ValidationError('Reference image must be PNG, JPEG, WebP, GIF or SVG');
  const bytes = Buffer.from(m[3], 'base64');
  if (bytes.length > 8 * 1024 * 1024) throw new ValidationError('Reference image is too large (max 8 MB)');
  return { mime: m[1], bytes };
}

/** region: brush strokes in image pixel coordinates; must cover something inside the image. */
export function validateRegion(region, width, height) {
  if (!region || !Array.isArray(region.strokes) || !region.strokes.length) {
    throw new ValidationError('Brush over the area to redraw first');
  }
  if (region.strokes.length > 500) throw new ValidationError('Too many brush strokes');
  const strokes = region.strokes.map((s) => {
    const radius = Number(s.radius);
    if (!Number.isFinite(radius) || radius < 1 || radius > 200) throw new ValidationError('Invalid brush size');
    if (!Array.isArray(s.points) || !s.points.length || s.points.length > 5000) {
      throw new ValidationError('Invalid brush stroke');
    }
    const points = s.points.map((p) => {
      const x = Number(p[0]);
      const y = Number(p[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ValidationError('Invalid brush point');
      return [Math.min(width, Math.max(0, x)), Math.min(height, Math.max(0, y))];
    });
    return { radius, points };
  });
  return { strokes };
}

export function validateRenderSize(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 64 || h < 64 || w > 2048 || h > 2048) {
    throw new ValidationError('Invalid render size');
  }
  return { width: w, height: h };
}
