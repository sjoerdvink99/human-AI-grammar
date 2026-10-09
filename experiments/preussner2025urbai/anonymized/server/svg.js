// Deterministic SVG handling: validation of generative visual outputs, sanitising,
// raster wrapping, and swapping embedded rasters for short placeholders in prompts.

const MAX_SVG_BYTES = 3_000_000;

/** Remove anything executable or external from an SVG string. */
export function sanitizeSvg(svg) {
  let s = String(svg);
  s = s.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<script[^>]*\/>/gi, '');
  s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // only allow data: and internal (#id) references
  s = s.replace(/\s(xlink:href|href)\s*=\s*("|')(?!data:image\/|#|raster:)[^"']*\2/gi, '');
  s = s.replace(/javascript:/gi, '');
  return s.trim();
}

/** Validate that a string is a usable standalone SVG document. Throws with a reason. */
export function validateSvg(svg) {
  if (typeof svg !== 'string') throw new Error('SVG must be a string');
  const s = svg.trim();
  if (s.length > MAX_SVG_BYTES) throw new Error('SVG is too large');
  if (!/^<svg[\s>]/i.test(s)) throw new Error('Output does not start with <svg>');
  if (!/<\/svg>\s*$/i.test(s)) throw new Error('Output does not end with </svg>');
  if (!/viewBox\s*=/.test(s.slice(0, s.indexOf('>') + 1))) throw new Error('SVG root has no viewBox');
  // crude well-formedness check: balanced tags
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let m;
  const body = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  while ((m = re.exec(body))) {
    const [, close, name, , self] = m;
    if (self) continue;
    if (close) {
      if (stack.pop() !== name) throw new Error(`Unbalanced tag </${name}>`);
    } else stack.push(name);
  }
  if (stack.length) throw new Error(`Unclosed tag <${stack[stack.length - 1]}>`);
  return true;
}

export function ensureXmlns(svg) {
  return /<svg[^>]*xmlns=/.test(svg) ? svg : svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}

/** Clean, normalise and validate a model- or user-provided SVG. */
export function normalizeSvg(svg) {
  let s = String(svg || '').trim();
  const fence = s.match(/```(?:svg|xml)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const start = s.search(/<svg[\s>]/i);
  const end = s.toLowerCase().lastIndexOf('</svg>');
  if (start >= 0 && end > start) s = s.slice(start, end + 6);
  else if (start >= 0) s = closeOpenTags(s.slice(start));
  s = ensureXmlns(sanitizeSvg(s));
  if (!/^<svg[^>]*viewBox/i.test(s)) {
    const w = parseFloat((s.match(/<svg[^>]*\swidth="([\d.]+)/i) || [])[1]);
    const h = parseFloat((s.match(/<svg[^>]*\sheight="([\d.]+)/i) || [])[1]);
    if (w && h) s = s.replace(/<svg/i, `<svg viewBox="0 0 ${w} ${h}"`);
  }
  validateSvg(s);
  return s;
}

/** Repair a truncated SVG: drop a dangling partial tag and close every element left open. */
export function closeOpenTags(svg) {
  let s = svg.replace(/<[^>]*$/, '');
  const body = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = re.exec(body))) {
    if (m[4]) continue;
    if (m[1]) { if (stack[stack.length - 1] === m[2]) stack.pop(); }
    else stack.push(m[2]);
  }
  return s + stack.reverse().map(t => `</${t}>`).join('');
}

export function viewBoxOf(svg) {
  const m = String(svg).match(/viewBox\s*=\s*"([^"]+)"/);
  if (!m) return { x: 0, y: 0, width: 100, height: 100 };
  const [x, y, width, height] = m[1].trim().split(/[\s,]+/).map(Number);
  return { x, y, width, height };
}

/** Wrap a raster upload (PNG/JPEG) in an SVG whose base layer is the raster. */
export function wrapRaster(mime, base64, width, height) {
  const w = Math.round(width) || 1024, h = Math.round(height) || 768;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    `<image id="base-raster" x="0" y="0" width="${w}" height="${h}" href="data:${mime};base64,${base64}"/></svg>`;
}

/**
 * Replace embedded data: images with placeholders (raster:IMG1 …) so prompts stay small.
 * Returns the stripped SVG and the images to hand to the model.
 */
export function extractRasters(svg, prefix = 'IMG') {
  const images = [];
  const stripped = String(svg).replace(/data:(image\/(?:png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=\s]+)/g, (_, mime, b64) => {
    const name = `${prefix}${images.length + 1}`;
    images.push({ name, mime, base64: b64.replace(/\s/g, '') });
    return `raster:${name}`;
  });
  return { svg: stripped, images };
}

/** Put the embedded rasters back in place of their placeholders. */
export function restoreRasters(svg, images) {
  let s = svg;
  for (const img of images) s = s.split(`raster:${img.name}`).join(`data:${img.mime};base64,${img.base64}`);
  // placeholders the model invented must not survive
  return s.replace(/\s(xlink:href|href)\s*=\s*"raster:[^"]*"/g, '');
}
