// Validation of generative outputs. Each validator either returns a cleaned,
// typed object or throws a ValidationError, so invalid model output is never committed.

export class ValidationError extends Error {}

const str = (v, name, { min = 1, max = 4000 } = {}) => {
  if (typeof v !== 'string') throw new ValidationError(`${name} must be a string`);
  const s = v.trim();
  if (s.length < min) throw new ValidationError(`${name} is empty`);
  return s.slice(0, max);
};
const arr = (v, name, { min = 0, max = 50 } = {}) => {
  if (!Array.isArray(v)) throw new ValidationError(`${name} must be an array`);
  if (v.length < min) throw new ValidationError(`${name} needs at least ${min} item(s)`);
  return v.slice(0, max);
};
const slug = (s, i) =>
  (s || '').toString().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `item-${i + 1}`;

/** Pull the first JSON object or array out of a model's text answer. */
export function parseJsonOutput(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new ValidationError('model returned no JSON');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  if (end <= start) throw new ValidationError('model returned incomplete JSON');
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch (e) {
    throw new ValidationError(`model returned invalid JSON: ${e.message}`);
  }
}

/** r2 concepts: {topic, concepts:[{id,name,explanation}]} */
export function validateConcepts(o) {
  const concepts = arr(o?.concepts, 'concepts', { min: 1, max: 12 }).map((c, i) => ({
    id: slug(c?.id || c?.name, i),
    name: str(c?.name, `concepts[${i}].name`, { max: 120 }),
    explanation: str(c?.explanation, `concepts[${i}].explanation`, { max: 800 }),
  }));
  const seen = new Set();
  for (const c of concepts) {
    while (seen.has(c.id)) c.id += '-x';
    seen.add(c.id);
  }
  return { topic: str(o?.topic, 'topic', { max: 200 }), concepts };
}

/** r4 plan */
export function validatePlan(o) {
  const age = Number(o?.audienceAge);
  return {
    title: str(o?.title, 'title', { max: 160 }),
    audienceAge: Number.isFinite(age) ? Math.min(12, Math.max(3, Math.round(age))) : 7,
    learningGoal: str(o?.learningGoal, 'learningGoal', { max: 600 }),
    setting: str(o?.setting, 'setting', { max: 600 }),
    characters: arr(o?.characters, 'characters', { min: 1, max: 6 }).map((c, i) =>
      str(typeof c === 'string' ? c : c?.name && `${c.name}${c.description ? ' — ' + c.description : ''}`, `characters[${i}]`, { max: 300 })),
    beats: arr(o?.beats, 'beats', { min: 2, max: 10 }).map((b, i) => ({
      id: `b${i + 1}`,
      summary: str(typeof b === 'string' ? b : b?.summary, `beats[${i}]`, { max: 600 }),
    })),
  };
}

/** r6 story: plain prose */
export function validateStory(text) {
  const s = str(text, 'story', { min: 40, max: 20000 })
    .replace(/^```[a-z]*\s*|```$/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  return s;
}

/**
 * r7 matches: for each plan beat, quotes from the story that realize it.
 * Quotes that do not occur verbatim in the story are dropped, so every
 * selection really refers into r6.
 */
export function validateMatches(o, story, beats) {
  const beatIds = new Set(beats.map((b) => b.id));
  const items = arr(o?.matches, 'matches', { max: 100 });
  const out = [];
  for (const m of items) {
    if (!beatIds.has(m?.beatId)) continue;
    for (const q of Array.isArray(m?.quotes) ? m.quotes : []) {
      if (typeof q !== 'string') continue;
      const quote = q.trim();
      if (quote.length < 3) continue;
      const start = story.indexOf(quote);
      if (start < 0) continue;
      out.push({ beatId: m.beatId, quote, start, end: start + quote.length });
    }
  }
  return out;
}

/** r9 visual design */
export function validateVisualDesign(o) {
  const palette = arr(o?.palette ?? [], 'palette', { max: 8 })
    .filter((c) => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.trim()))
    .map((c) => c.trim());
  return {
    artStyle: str(o?.artStyle, 'artStyle', { max: 400 }),
    palette,
    characters: arr(o?.characters, 'characters', { min: 1, max: 5 }).map((c, i) => ({
      name: str(c?.name, `characters[${i}].name`, { max: 80 }),
      appearance: str(c?.appearance, `characters[${i}].appearance`, { max: 600 }),
    })),
    settings: arr(o?.settings, 'settings', { min: 1, max: 4 }).map((s, i) => ({
      name: str(s?.name, `settings[${i}].name`, { max: 80 }),
      look: str(s?.look, `settings[${i}].look`, { max: 600 }),
    })),
  };
}

/** r13 pages */
export function validatePages(o, design) {
  const charNames = new Set(design.characters.map((c) => c.name));
  const settingNames = new Set(design.settings.map((s) => s.name));
  return arr(o?.pages, 'pages', { min: 2, max: 14 }).map((p, i) => ({
    page: i + 1,
    text: str(p?.text, `pages[${i}].text`, { max: 1500 }),
    scene: str(p?.scene, `pages[${i}].scene`, { max: 800 }),
    characters: (Array.isArray(p?.characters) ? p.characters : []).filter((n) => charNames.has(n)),
    setting: settingNames.has(p?.setting) ? p.setting : design.settings[0].name,
  }));
}

/** r11/r12/r15 images: a sanitized standalone SVG document. */
export function validateSvg(text) {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new ValidationError('model returned no <svg> element');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])\s*(?:javascript|https?):[^"']*/gi, '$1#');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 200_000) throw new ValidationError('SVG too large');
  return svg;
}
