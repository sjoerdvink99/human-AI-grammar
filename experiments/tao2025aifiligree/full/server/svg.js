// Deterministic tools for the visual medium: extract/validate/sanitize model SVG output,
// and composite a redrawn patch into a render using the brushed region as a mask.

const MAX_SVG_BYTES = 600_000;

/** Pull the first complete <svg>…</svg> out of a model response. Throws if none. */
export function extractSvg(text) {
  const start = text.search(/<svg[\s>]/i);
  const end = text.lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('Model output did not contain an SVG image');
  return text.slice(start, end + '</svg>'.length);
}

/** Remove anything executable or external. */
export function sanitizeSvg(svg) {
  let s = svg;
  s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, '');
  s = s.replace(/<script[^>]*\/>/gi, '');
  s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  // only local (#id) or inline raster data hrefs survive
  s = s.replace(/\s(xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _x, _q, a, b) => {
    const v = (a ?? b ?? '').trim();
    return v.startsWith('#') || /^data:image\/(png|jpe?g|webp|gif);/i.test(v) ? m : '';
  });
  s = s.replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
  s = s.replace(/<!ENTITY[\s\S]*?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  return s;
}

function rootTag(svg) {
  const m = svg.match(/^<svg\b[^>]*>/i);
  if (!m) throw new Error('Not an SVG document');
  return m[0];
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[2] ?? m[3]) : null;
}

/**
 * Validate a model-produced SVG and normalise it to the requested pixel size.
 * The model's own viewBox is kept (content scales into width×height); a missing viewBox gets 0 0 w h.
 */
export function normalizeSvg(raw, width, height) {
  const svg = sanitizeSvg(extractSvg(raw));
  if (svg.length > MAX_SVG_BYTES) throw new Error('Generated SVG is too large');
  const tag = rootTag(svg);
  const viewBox = attr(tag, 'viewBox') || `0 0 ${width} ${height}`;
  const vb = viewBox.trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) {
    throw new Error('Generated SVG has an invalid viewBox');
  }
  const inner = svg.slice(tag.length, svg.length - '</svg>'.length);
  if (!/<(path|circle|ellipse|rect|polygon|polyline|line|g|use)\b/i.test(inner)) {
    throw new Error('Generated SVG contains no drawing elements');
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${width}" height="${height}" viewBox="${vb.join(' ')}" preserveAspectRatio="xMidYMid meet">` +
    inner +
    `</svg>`
  );
}

/** Give every id in an SVG a prefix so layers can share one document. */
export function prefixIds(svg, prefix) {
  const ids = new Set();
  svg.replace(/\sid\s*=\s*"([^"]+)"/g, (_m, id) => ids.add(id));
  svg.replace(/\sid\s*=\s*'([^']+)'/g, (_m, id) => ids.add(id));
  if (!ids.size) return svg;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let out = svg;
  for (const id of ids) {
    const e = esc(id);
    out = out
      .replace(new RegExp(`(\\sid\\s*=\\s*["'])${e}(["'])`, 'g'), `$1${prefix}${id}$2`)
      .replace(new RegExp(`url\\(\\s*#${e}\\s*\\)`, 'g'), `url(#${prefix}${id})`)
      .replace(new RegExp(`(href\\s*=\\s*["'])#${e}(["'])`, 'g'), `$1#${prefix}${id}$2`);
  }
  return out;
}

/** Turn region_1 (brush strokes in image pixels) into SVG path data. */
export function regionToPaths(region) {
  return region.strokes
    .map((s) => {
      const pts = s.points;
      const d =
        pts.length === 1
          ? `M${pts[0][0]} ${pts[0][1]} l0.01 0`
          : 'M' + pts.map(([x, y]) => `${round(x)} ${round(y)}`).join(' L');
      return `<path d="${d}" fill="none" stroke="white" stroke-width="${round(s.radius * 2)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join('');
}

const round = (n) => Math.round(n * 10) / 10;

/** Bounding box of a region, clamped to the image. */
export function regionBBox(region, width, height) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of region.strokes) {
    for (const [x, y] of s.points) {
      x0 = Math.min(x0, x - s.radius);
      y0 = Math.min(y0, y - s.radius);
      x1 = Math.max(x1, x + s.radius);
      y1 = Math.max(y1, y + s.radius);
    }
  }
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(width, Math.ceil(x1));
  y1 = Math.min(height, Math.ceil(y1));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/**
 * Composite a redrawn patch over the base render, visible only inside the brushed region
 * (with a softly feathered edge). Everything outside the region is the base render, untouched.
 */
export function compositeRegion(baseSvg, patchSvg, region, width, height, tag) {
  const maskId = `redraw-mask-${tag}`;
  const featherId = `redraw-feather-${tag}`;
  const patch = prefixIds(patchSvg, `r${tag}-`);
  const nestedPatch = patch.replace(/^<svg\b/i, `<svg x="0" y="0"`);
  const nestedBase = baseSvg.replace(/^<svg\b/i, `<svg x="0" y="0"`);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><filter id="${featherId}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><feGaussianBlur stdDeviation="2"/></filter>` +
    `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">` +
    `<g filter="url(#${featherId})">${regionToPaths(region)}</g></mask></defs>` +
    `<g data-layer="base">${nestedBase}</g>` +
    `<g data-layer="redraw-${tag}" mask="url(#${maskId})">${nestedPatch}</g>` +
    `</svg>`
  );
}
