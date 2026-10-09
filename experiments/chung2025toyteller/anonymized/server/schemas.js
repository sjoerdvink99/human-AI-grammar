// Types and validators for the design's representations. Each validator enforces its
// representation's constraints in code, not only in the prompt.

export const TYPOLOGIES = ['linear', 'L-shaped', 'courtyard', 'compact', 'open-plan', 'split-wing']; // r5 label categorical
export const ROOM_TYPES = ['living', 'kitchen', 'dining', 'bedroom', 'bathroom', 'study', 'hall', 'storage', 'garage', 'terrace', 'utility'];
export const ITEM_KINDS = ['door', 'window', 'bed', 'sofa', 'table', 'kitchen-counter', 'bath', 'toilet', 'desk', 'wardrobe', 'stairs', 'plant'];

// r4 artifact numeric — the feature vector shared by r4_*, r15 and r16.
export const FEATURE_SPEC = {
  area: { min: 10, max: 1000, unit: 'm²', desc: 'gross floor area' },
  aspectRatio: { min: 1, max: 8, unit: '', desc: 'long side / short side of the envelope' },
  compactness: { min: 0, max: 1, unit: '', desc: '1 = square-like, 0 = very spread out' },
  corners: { min: 3, max: 24, unit: '', desc: 'number of outline corners', int: true },
  openness: { min: 0, max: 1, unit: '', desc: 'share of open, shared space' },
  privacy: { min: 0, max: 1, unit: '', desc: 'separation of private rooms from public rooms' },
  roomCount: { min: 1, max: 20, unit: '', desc: 'number of rooms', int: true },
};
export const FEATURE_KEYS = Object.keys(FEATURE_SPEC);

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const str = (v, d = '') => (typeof v === 'string' ? v.trim() : v == null ? d : String(v));

/** r1 instruction record — design brief */
export function validateBrief(b = {}) {
  const rooms = Array.isArray(b.rooms) ? b.rooms.map((r) => str(r)).filter(Boolean) : str(b.rooms).split(',').map((s) => s.trim()).filter(Boolean);
  return {
    title: str(b.title, 'Untitled house') || 'Untitled house',
    occupants: clamp(Math.round(num(b.occupants, 2)), 1, 20),
    siteWidth: clamp(num(b.siteWidth, 20), 5, 100),
    siteDepth: clamp(num(b.siteDepth, 15), 5, 100),
    rooms,
    style: str(b.style),
    budget: str(b.budget),
    notes: str(b.notes),
  };
}

export function validateFeatures(f = {}) {
  const out = {};
  for (const [k, s] of Object.entries(FEATURE_SPEC)) {
    if (!(k in f) || !Number.isFinite(Number(f[k]))) throw new Error(`feature "${k}" missing or not a number`);
    let v = clamp(Number(f[k]), s.min, s.max);
    out[k] = s.int ? Math.round(v) : Math.round(v * 100) / 100;
  }
  return out;
}

export function validateTypology(t = {}) {
  const raw = typeof t === 'string' ? t : t.typology;
  const hit = TYPOLOGIES.find((x) => x.toLowerCase() === str(raw).toLowerCase());
  if (!hit) throw new Error(`typology must be one of ${TYPOLOGIES.join(', ')}`);
  return { typology: hit, reason: str(t.reason) };
}

/** bounds = {minX,minY,maxX,maxY}; rooms are clamped inside them. */
export function validateRooms(v, bounds) {
  const list = Array.isArray(v) ? v : v?.rooms;
  if (!Array.isArray(list) || list.length === 0) throw new Error('rooms must be a non-empty array');
  return list.slice(0, 30).map((r, i) => {
    let w = clamp(num(r.w, 3), 1, bounds.maxX - bounds.minX);
    let h = clamp(num(r.h, 3), 1, bounds.maxY - bounds.minY);
    const x = clamp(num(r.x, bounds.minX), bounds.minX, bounds.maxX - w);
    const y = clamp(num(r.y, bounds.minY), bounds.minY, bounds.maxY - h);
    const type = ROOM_TYPES.includes(str(r.type)) ? str(r.type) : 'living';
    return { id: `room${i + 1}`, name: str(r.name, type) || type, type, x: round(x), y: round(y), w: round(w), h: round(h) };
  });
}

export function validateItems(v, bounds) {
  const list = Array.isArray(v) ? v : v?.items;
  if (!Array.isArray(list)) throw new Error('items must be an array');
  return list.slice(0, 120).filter((it) => ITEM_KINDS.includes(str(it.kind))).map((it, i) => {
    const w = clamp(num(it.w, 1), 0.2, 10);
    const h = clamp(num(it.h, 1), 0.2, 10);
    return {
      id: `item${i + 1}`, kind: str(it.kind), room: str(it.room),
      x: round(clamp(num(it.x, bounds.minX), bounds.minX, bounds.maxX - w)),
      y: round(clamp(num(it.y, bounds.minY), bounds.minY, bounds.maxY - h)),
      w: round(w), h: round(h),
    };
  });
}

export function validateFootprint(pts) {
  if (!Array.isArray(pts) || pts.length < 3) throw new Error('footprint needs at least 3 points');
  return pts.map((p) => ({ x: round(num(p.x)), y: round(num(p.y)) }));
}

/** r2 artifact visual* — mood images as SVG; scripts and event handlers stripped. */
export function validateMoodImages(v) {
  const list = Array.isArray(v) ? v : v?.images;
  if (!Array.isArray(list) || list.length === 0) throw new Error('images must be a non-empty array');
  const imgs = list.map((im) => ({ title: str(im.title, 'Mood'), svg: sanitizeSvg(str(im.svg)) })).filter((im) => im.svg);
  if (!imgs.length) throw new Error('no valid <svg> images');
  return imgs.slice(0, 6);
}

export function sanitizeSvg(s) {
  const m = s.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return '';
  return m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#');
}

export function boundsOf(points) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

const round = (v) => Math.round(v * 10) / 10;
