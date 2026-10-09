// Validation of representations that cross the HTTP boundary.

export const EDIT_ACTIONS = ['replace', 'restyle', 'recolor'];

function str(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function int(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

/** r2 / r10: instruction spatial* — at least one positive point inside the image. */
export function validatePoints(points, width, height) {
  if (!Array.isArray(points)) throw new Error('points must be an array');
  const out = points
    .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), positive: p.positive !== false }))
    .filter((p) => p.x >= 0 && p.y >= 0 && p.x < width && p.y < height)
    .slice(0, 20);
  if (!out.some((p) => p.positive)) throw new Error('mark at least one point on the object');
  return out;
}

/** r3: instruction record — edit request. */
export function validateEditRequest(r) {
  const action = EDIT_ACTIONS.includes(r?.action) ? r.action : null;
  if (!action) throw new Error(`action must be one of ${EDIT_ACTIONS.join(', ')}`);
  const change = str(r.change, 200);
  if (!change) throw new Error('describe the change');
  return { action, change, dilation: int(r.dilation, 0, 40, 8) };
}

/** r11: instruction record — removal request. */
export function validateRemoveRequest(r) {
  return { action: 'remove', background_hint: str(r?.background_hint, 200), dilation: int(r?.dilation, 0, 40, 10) };
}

/** r8 / r14: selection spatial — bounding box. */
export function validateBox(b, width, height) {
  const x = int(b?.x, 0, width - 1, 0);
  const y = int(b?.y, 0, height - 1, 0);
  const w = int(b?.w, 1, width - x, 1);
  const h = int(b?.h, 1, height - y, 1);
  return { x, y, w, h };
}

/** Sanitise a model-written SVG patch: no scripts, no external resources. */
export function sanitizeSvg(svg, w, h) {
  if (typeof svg !== 'string') throw new Error('svg missing');
  let s = svg.trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('model output is not an SVG document');
  s = s.slice(start, end + 6);
  if (s.length > 300000) throw new Error('svg too large');
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("(?!#)[^"]*"|'(?!#)[^']*')/gi, '$1"#"');
  // Force the patch to the bounding-box coordinate system.
  s = s.replace(/<svg\b[^>]*>/i, (tag) => {
    let t = tag.replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    if (!/xmlns=/.test(t)) t = t.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    return t.replace('<svg', `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"`);
  });
  return s;
}
