// Validation for every representation that a model or a human produces.
// Names follow the design identifiers (r2 layout, r3 regions, r5 settings, ...).

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v)));
const str = (v, max = 400) => String(v ?? '').trim().slice(0, max);

/** r2 (artifact spatial): labelled bounding boxes, normalised to 0..1 */
export function validateLayout(json) {
  const arr = Array.isArray(json) ? json : json?.objects;
  if (!Array.isArray(arr)) throw new Error('layout must be an array of objects');
  const out = arr
    .filter((o) => o && o.label && [o.x, o.y, o.w, o.h].every((n) => Number.isFinite(Number(n))))
    .map((o) => {
      const x = clamp01(o.x), y = clamp01(o.y);
      return { label: str(o.label, 60), x, y, w: Math.min(clamp01(o.w), 1 - x), h: Math.min(clamp01(o.h), 1 - y) };
    })
    .filter((o) => o.w > 0.005 && o.h > 0.005)
    .slice(0, 24);
  if (!out.length) throw new Error('layout has no valid boxes');
  return out;
}

/** r3 (artifact spatial): labelled polygons covering the major regions, normalised to 0..1 */
export function validateRegions(json) {
  const arr = Array.isArray(json) ? json : json?.regions;
  if (!Array.isArray(arr)) throw new Error('regions must be an array');
  const out = arr
    .filter((r) => r && r.label && Array.isArray(r.points))
    .map((r) => ({
      label: str(r.label, 60),
      points: r.points
        .filter((p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite))
        .map(([x, y]) => [clamp01(x), clamp01(y)]),
    }))
    .filter((r) => r.points.length >= 3)
    .slice(0, 16);
  if (!out.length) throw new Error('regions has no valid polygons');
  return out;
}

export const STRUCTURE_STRENGTHS = ['loose', 'balanced', 'strict'];

/** r5 (instruction record): generation settings */
export function validateSettings(s = {}) {
  const variations = Math.round(Number(s.variations ?? 3));
  return {
    variations: Math.min(4, Math.max(1, Number.isFinite(variations) ? variations : 3)),
    style: str(s.style ?? '', 80),
    palette: str(s.palette ?? '', 80),
    mood: str(s.mood ?? '', 80),
    structureStrength: STRUCTURE_STRENGTHS.includes(s.structureStrength) ? s.structureStrength : 'balanced',
  };
}

/** r4 (instruction language) */
export function validateBrief(b) {
  const brief = str(b, 2000);
  if (!brief) throw new Error('brief is required');
  return brief;
}

/** r6 (instruction language)*: keyword list */
export function validateKeywords(k) {
  if (!Array.isArray(k)) return [];
  const seen = new Set();
  const out = [];
  for (const w of k) {
    const s = str(w, 60);
    if (s && !seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); out.push(s); }
  }
  return out.slice(0, 40);
}

/** r7 (instruction language)*: exactly n expansions */
export function makeValidateExpansions(n) {
  return (json) => {
    const arr = Array.isArray(json) ? json : json?.expansions;
    if (!Array.isArray(arr)) throw new Error('expected {"expansions": [...]}');
    const out = arr.map((e) => str(e, 1200)).filter(Boolean);
    if (out.length < n) throw new Error(`expected ${n} expansions, got ${out.length}`);
    return out.slice(0, n);
  };
}

/** r9 (artifact visual): an SVG document, sanitised */
export function sanitizeSvg(text) {
  const m = String(text).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('no <svg> element in output');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])(?!#)[^"']*(["'])/gi, '$1#$2');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 400000) throw new Error('svg too large');
  return svg;
}

/** r10 (selection record) */
export function validateSelection(sel, round) {
  const image = round?.images.find((i) => i.id === sel?.imageId);
  if (!image) throw new Error('selection must refer to an image of the latest round');
  return { imageId: image.id, keywords: validateKeywords(sel.keywords) };
}
