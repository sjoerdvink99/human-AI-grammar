// [tool ...] steps and deterministic helpers: context extraction, JSON parsing, SVG sanitizing.

export const CONTEXT_FIELDS = ['request_text', 'date', 'weekday', 'time_of_day', 'season', 'holiday', 'keywords', 'moods', 'colors', 'photo'];

const STOP = new Set('a an the and or but of to in on for with at by from me my i you your it is are be this that some something paint draw make please want would like could can about into as so just'.split(' '));
const MOOD_WORDS = ['calm', 'peaceful', 'happy', 'joyful', 'sad', 'melancholy', 'lonely', 'cozy', 'warm', 'cold', 'dreamy', 'nostalgic', 'energetic', 'mysterious', 'dark', 'bright', 'romantic', 'hopeful', 'tired', 'excited', 'anxious', 'serene', 'playful', 'gloomy', 'festive', 'quiet'];
const COLOR_WORDS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'violet', 'pink', 'brown', 'black', 'white', 'gray', 'grey', 'gold', 'silver', 'teal', 'cyan', 'magenta', 'pastel', 'neon', 'monochrome'];
const HOLIDAYS = [
  [1, 1, "New Year's Day"], [2, 14, "Valentine's Day"], [3, 17, "St. Patrick's Day"], [4, 22, 'Earth Day'],
  [5, 1, 'May Day'], [6, 21, 'Midsummer'], [10, 31, 'Halloween'], [11, 11, 'Remembrance Day'],
  [12, 24, 'Christmas Eve'], [12, 25, 'Christmas'], [12, 31, "New Year's Eve"],
];

/** [tool_1 extract]: request (+ optional photo stats) → context record. Deterministic. */
export function tool1Extract(requestText, { now = new Date(), photo = null } = {}) {
  const text = String(requestText || '').trim();
  const words = text.toLowerCase().match(/[a-z']+/g) || [];
  const keywords = [...new Set(words.filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 12);
  const month = now.getMonth() + 1, day = now.getDate(), hour = now.getHours();
  const season = [12, 1, 2].includes(month) ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'autumn';
  const time_of_day = hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 21 ? 'evening' : 'night';
  const doy = (m, d) => Math.floor((Date.UTC(now.getFullYear(), m - 1, d) - Date.UTC(now.getFullYear(), 0, 1)) / 864e5);
  const today = doy(month, day);
  let holiday = null;
  for (const [m, d, name] of HOLIDAYS) {
    const diff = doy(m, d) - today;
    if (diff >= 0 && diff <= 14 && (!holiday || diff < holiday.days_until)) holiday = { name, days_until: diff };
  }
  const ctx = {
    request_text: text,
    date: `${now.getFullYear()}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    weekday: now.toLocaleDateString('en-US', { weekday: 'long' }),
    time_of_day,
    season,
    holiday,
    keywords,
    moods: MOOD_WORDS.filter((m) => words.includes(m)),
    colors: COLOR_WORDS.filter((c) => words.includes(c)),
  };
  if (photo) ctx.photo = photoStats(photo);
  return ctx;
}

function photoStats(p) {
  const w = Number(p.width) || 0, h = Number(p.height) || 0;
  const [r, g, b] = (p.avg_color || [128, 128, 128]).map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))));
  const brightness = Math.round(((0.299 * r + 0.587 * g + 0.114 * b) / 255) * 100) / 100;
  return {
    width: w, height: h,
    orientation: w > h ? 'landscape' : w < h ? 'portrait' : 'square',
    avg_color: '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join(''),
    brightness,
    tone: brightness > 0.65 ? 'bright' : brightness < 0.35 ? 'dark' : 'mid-tone',
  };
}

/** Extract the first JSON object/array from model text. */
export function parseJson(text) {
  const s = String(text).replace(/```(?:json)?/g, '');
  const start = s.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = s[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(s.slice(start, i + 1));
  }
  throw new Error('unterminated JSON in model output');
}

/** Keep only fields of a context record named in `keys`. */
export function pickFields(ctx, keys) {
  const out = {};
  for (const k of keys) if (k in ctx) out[k] = ctx[k];
  return out;
}

/** Validate a score vector against the context fields actually present. */
export function validateVector(v, ctx) {
  if (!v || typeof v !== 'object') throw new Error('vector must be an object');
  const out = {};
  for (const k of Object.keys(ctx)) {
    const n = Number(v[k]);
    out[k] = Number.isFinite(n) ? Math.max(0, Math.min(1, Math.round(n * 100) / 100)) : 0;
  }
  return out;
}

export function validateStringList(list, min = 1, max = 8) {
  if (!Array.isArray(list)) throw new Error('expected a list');
  const out = list.map((x) => (typeof x === 'string' ? x : x?.text || x?.title || '')).map((s) => String(s).trim()).filter(Boolean);
  if (out.length < min) throw new Error(`expected at least ${min} items`);
  return out.slice(0, max);
}

/** Extract and sanitize an SVG document from model text. */
export function sanitizeSvg(text, { allowHref = null } = {}) {
  const m = String(text).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('no <svg> in model output');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  svg = svg.replace(/(xlink:href|href)\s*=\s*("([^"]*)"|'([^']*)')/gi, (all, attr, q, a, b) => {
    const v = a ?? b;
    return v.startsWith('#') || (allowHref && v === allowHref) ? all : '';
  });
  if (!/xmlns=/.test(svg.slice(0, 200))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (allowHref && !/xmlns:xlink=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  return svg;
}

export const EDITING_MODELS = ['local_edit', 'restyle', 'compose', 'repaint'];
