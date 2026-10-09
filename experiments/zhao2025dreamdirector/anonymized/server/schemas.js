// Fixed categorical sets and validators for every model output.

// r5: theme values (selection categorical)
export const THEMES = ['friendship', 'courage', 'kindness', 'curiosity', 'sharing', 'family', 'nature', 'feelings'];
// r19: reaction stickers (selection categorical)
export const REACTIONS = ['love', 'funny', 'exciting', 'scary', 'sleepy', 'again'];

export class ValidationError extends Error {}

const str = (v, name, { min = 1, max = 4000 } = {}) => {
  if (typeof v !== 'string') throw new ValidationError(`${name} must be text`);
  const s = v.trim();
  if (s.length < min) throw new ValidationError(`${name} is empty`);
  if (s.length > max) throw new ValidationError(`${name} is too long`);
  return s;
};
const strList = (v, name, { min = 1, max = 20, itemMax = 2000 } = {}) => {
  if (!Array.isArray(v)) throw new ValidationError(`${name} must be a list`);
  const out = v.map((x, i) => str(x, `${name}[${i}]`, { max: itemMax }));
  if (out.length < min || out.length > max) throw new ValidationError(`${name} must have ${min}–${max} items`);
  return out;
};

export const validateThemes = (v) => {
  if (!Array.isArray(v)) throw new ValidationError('themes must be a list');
  const bad = v.filter((t) => !THEMES.includes(t));
  if (bad.length) throw new ValidationError(`unknown theme(s): ${bad.join(', ')}`);
  return [...new Set(v)];
};
export const validateReactions = (v) => {
  if (!Array.isArray(v)) throw new ValidationError('reactions must be a list');
  if (v.some((t) => !REACTIONS.includes(t))) throw new ValidationError('unknown reaction');
  return [...new Set(v)];
};

export const outputs = {
  adapt: (o) => ({ storySeed: str(o.storySeed, 'storySeed', { max: 1500 }) }),
  extract: (o) => {
    const elements = strList(o.elements, 'elements', { min: 3, max: 12, itemMax: 40 });
    return { elements: [...new Set(elements)] };
  },
  ideas: (o) => {
    if (!Array.isArray(o.ideas) || o.ideas.length < 2 || o.ideas.length > 5) throw new ValidationError('ideas must have 2–5 items');
    return { ideas: o.ideas.map((x, i) => ({ title: str(x.title, `ideas[${i}].title`, { max: 80 }), idea: str(x.idea, `ideas[${i}].idea`, { max: 600 }) })) };
  },
  outline: (o) => ({
    title: str(o.title, 'title', { max: 100 }),
    heroLook: str(o.heroLook, 'heroLook', { max: 500 }),
    outline: strList(o.outline, 'outline', { min: 3, max: 10, itemMax: 400 }),
  }),
  image_prompt: (o) => ({ imagePrompt: str(o.imagePrompt, 'imagePrompt', { max: 1200 }) }),
  revise_prompt: (o) => ({ imagePrompt: str(o.imagePrompt, 'imagePrompt', { max: 1200 }), changes: typeof o.changes === 'string' ? o.changes.trim() : '' }),
  story: (o) => ({ title: str(o.title, 'title', { max: 100 }), paragraphs: strList(o.paragraphs, 'paragraphs', { min: 3, max: 20, itemMax: 1200 }) }),
  pages: (o) => ({ pages: strList(o.pages, 'pages', { min: 4, max: 8, itemMax: 600 }) }),
  page_prompts: (o, n) => {
    const prompts = strList(o.prompts, 'prompts', { min: n, max: n, itemMax: 1200 });
    return { prompts };
  },
  illustrate: (o) => ({ svg: sanitizeSvg(o.svg), alt: typeof o.alt === 'string' ? o.alt.slice(0, 200) : '' }),
};

/** Keep only a self-contained <svg>…</svg>; strip scripts, event handlers, external refs. */
export function sanitizeSvg(svg) {
  if (typeof svg !== 'string') throw new ValidationError('svg must be text');
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new ValidationError('no <svg> element in output');
  let s = svg.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/xmlns=/.test(s.slice(0, 200))) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (s.length > 60000) throw new ValidationError('svg too large');
  return s;
}
