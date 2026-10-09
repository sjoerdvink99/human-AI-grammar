// One function per [model …] operation in design.json.
// Each prompt is built only from the representations in the state preceding that step.
import { callModel } from './model.js';

export const FACT_TYPES = ['value', 'trend', 'comparison', 'proportion', 'rank', 'event', 'other'];
export const TONES = ['formal', 'playful', 'minimal', 'bold', 'warm'];
export const LINK_TYPES = ['sequence', 'cause', 'contrast', 'elaboration'];
const HEX = /^#[0-9a-fA-F]{6}$/;

const SYSTEM_ANALYST =
  'You are model_1, an information designer who turns documents into infographic content. ' +
  'You are precise, never invent numbers that are not in the source, and answer only with the requested JSON.';
const SYSTEM_ILLUSTRATOR =
  'You are model_2, a flat-vector illustrator. You draw clean, simple, decorative SVG illustrations ' +
  'using only basic shapes (rect, circle, ellipse, path, polygon, line, g). No text, no scripts, no external references. ' +
  'Answer only with the requested JSON.';

// ---------- validation helpers ----------
export function sanitizeSvg(svg) {
  let s = String(svg || '').trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) return null;
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/<text[\s\S]*?<\/text>/gi, '');
  if (!/viewBox=/.test(s)) s = s.replace('<svg', '<svg viewBox="0 0 100 100"');
  if (!/xmlns=/.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

const clampStr = (s, n) => String(s || '').trim().slice(0, n);

// ---------- P1 [model_1 extract]: r1 source_text + r2 intent -> r3 sections* + r4 outline ----------
export async function extractSections({ source_text, intent }) {
  if (!source_text || source_text.trim().length < 40) throw new Error('Source text is too short.');
  const out = await callModel({
    role: 'model_1',
    system: SYSTEM_ANALYST,
    prompt:
      `INTENT (what the infographic should achieve):\n${intent || '(none given)'}\n\n` +
      `SOURCE TEXT:\n${source_text}\n\n` +
      'Split the source into 3 to 6 infographic sections that serve the intent. For each section give an id (s1, s2, ...), ' +
      'a heading of at most 6 words and a text of at most 60 words that summarises that part of the source and keeps every number, date and name relevant to it. ' +
      'Also give the narrative outline as a graph: one root node with id "title" and a title label, one node per section (same id, label = heading), ' +
      `and links between nodes, each with a type from ${LINK_TYPES.join(', ')}. The root links to sections with "elaboration".`,
    schema: {
      type: 'object',
      properties: {
        sections: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, heading: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'heading', 'text'] } },
        outline: {
          type: 'object',
          properties: {
            nodes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' } }, required: ['id', 'label'] } },
            links: { type: 'array', items: { type: 'object', properties: { source: { type: 'string' }, target: { type: 'string' }, type: { type: 'string', enum: LINK_TYPES } }, required: ['source', 'target', 'type'] } },
          },
          required: ['nodes', 'links'],
        },
      },
      required: ['sections', 'outline'],
    },
  });
  const sections = (out.sections || []).slice(0, 6).map((s, i) => ({
    id: `s${i + 1}`, _orig: s.id, heading: clampStr(s.heading, 60), text: clampStr(s.text, 480),
  }));
  if (sections.length < 1) throw new Error('Model returned no sections.');
  const idMap = Object.fromEntries(sections.map((s) => [s._orig, s.id]));
  idMap.title = 'title';
  sections.forEach((s) => delete s._orig);
  const rootLabel = (out.outline?.nodes || []).find((n) => n.id === 'title')?.label || 'Title';
  const nodes = [{ id: 'title', label: clampStr(rootLabel, 80) }, ...sections.map((s) => ({ id: s.id, label: s.heading }))];
  const ids = new Set(nodes.map((n) => n.id));
  let links = (out.outline?.links || [])
    .map((l) => ({ source: idMap[l.source], target: idMap[l.target], type: LINK_TYPES.includes(l.type) ? l.type : 'elaboration' }))
    .filter((l) => ids.has(l.source) && ids.has(l.target) && l.source !== l.target);
  // Every section must be reachable from the root.
  for (const s of sections) {
    if (!links.some((l) => l.target === s.id)) links.push({ source: 'title', target: s.id, type: 'elaboration' });
  }
  return { sections, outline: { nodes, links } };
}

// ---------- P1 [model_1 extract]: + r5 facts* + r6 fact_types* ----------
// Built only from the preceding state (r3 sections + r4 outline); the source text is not re-read.
export async function extractFacts({ sections, outline }) {
  const out = await callModel({
    role: 'model_1',
    system: SYSTEM_ANALYST,
    prompt:
      `SECTIONS:\n${sections.map((s) => `${s.id}: ${s.heading} — ${s.text}`).join('\n')}\n\n` +
      `OUTLINE LINKS:\n${outline.links.map((l) => `${l.source} -${l.type}-> ${l.target}`).join('\n')}\n\n` +
      'For each section, extract 1 to 3 concise data facts from its text (each a sentence of at most 18 words, preferably containing a number). ' +
      `Label each fact with exactly one type from: ${FACT_TYPES.join(', ')}.`,
    schema: {
      type: 'object',
      properties: {
        facts: { type: 'array', items: { type: 'object', properties: { sectionId: { type: 'string' }, text: { type: 'string' }, type: { type: 'string', enum: FACT_TYPES } }, required: ['sectionId', 'text', 'type'] } },
      },
      required: ['facts'],
    },
  });
  const sectionIds = new Set(sections.map((s) => s.id));
  const valid = (out.facts || []).filter((f) => sectionIds.has(f.sectionId) && f.text);
  const facts = valid.slice(0, 18).map((f, i) => ({ id: `f${i + 1}`, sectionId: f.sectionId, text: clampStr(f.text, 200) }));
  const fact_types = valid.slice(0, 18).map((f, i) => ({ factId: `f${i + 1}`, type: FACT_TYPES.includes(f.type) ? f.type : 'other' }));
  return { facts, fact_types };
}

// ---------- P2 [model_1 extract]: r5 + r6 -> r7 keywords* ----------
export function enforceKeyword(fact, keyword) {
  const k = String(keyword || '').trim();
  if (k && fact.text.toLowerCase().includes(k.toLowerCase())) {
    const i = fact.text.toLowerCase().indexOf(k.toLowerCase());
    return fact.text.slice(i, i + k.length); // exact span from the fact
  }
  // Fallback: longest word in the fact (selection must refer into r5).
  const words = fact.text.match(/[A-Za-z][A-Za-z-]{2,}/g) || [fact.text];
  return words.sort((a, b) => b.length - a.length)[0];
}

export async function extractKeywords({ facts, fact_types }) {
  const typeOf = Object.fromEntries(fact_types.map((t) => [t.factId, t.type]));
  const out = await callModel({
    role: 'model_1',
    system: SYSTEM_ANALYST,
    prompt:
      `FACTS:\n${facts.map((f) => `${f.id} [${typeOf[f.id] || 'other'}]: ${f.text}`).join('\n')}\n\n` +
      'For each fact, select the single most visualisable keyword or short phrase (1-3 words). ' +
      'It MUST be copied verbatim from the fact text. Prefer concrete nouns that can be drawn as an icon.',
    schema: {
      type: 'object',
      properties: { keywords: { type: 'array', items: { type: 'object', properties: { factId: { type: 'string' }, keyword: { type: 'string' } }, required: ['factId', 'keyword'] } } },
      required: ['keywords'],
    },
  });
  const byId = Object.fromEntries((out.keywords || []).map((k) => [k.factId, k.keyword]));
  return { keywords: facts.map((f) => ({ factId: f.id, keyword: enforceKeyword(f, byId[f.id]) })) };
}

// ---------- P2 [model_1 generate]~: -> r8 icon_prompts* ----------
export async function generateIconPrompts({ facts, fact_types, keywords }) {
  const typeOf = Object.fromEntries(fact_types.map((t) => [t.factId, t.type]));
  const kwOf = Object.fromEntries(keywords.map((k) => [k.factId, k.keyword]));
  const out = await callModel({
    role: 'model_1',
    system: SYSTEM_ANALYST,
    prompt:
      `FACTS WITH KEYWORDS:\n${facts.map((f) => `${f.id} [${typeOf[f.id]}] keyword="${kwOf[f.id]}": ${f.text}`).join('\n')}\n\n` +
      'For each fact write a short icon prompt (at most 15 words) describing a simple pictogram that represents the keyword in the context of the fact. ' +
      'Describe shapes and composition, not colours.',
    schema: {
      type: 'object',
      properties: { icon_prompts: { type: 'array', items: { type: 'object', properties: { factId: { type: 'string' }, prompt: { type: 'string' } }, required: ['factId', 'prompt'] } } },
      required: ['icon_prompts'],
    },
  });
  const byId = Object.fromEntries((out.icon_prompts || []).map((p) => [p.factId, p.prompt]));
  return { icon_prompts: facts.map((f) => ({ factId: f.id, prompt: clampStr(byId[f.id] || `simple pictogram of ${kwOf[f.id]}`, 200) })) };
}

// ---------- P2 [model_1 translate]: r8 icon_prompts* -> r9 icons* ----------
const FALLBACK_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
export async function translateIcons({ icon_prompts }) {
  const out = await callModel({
    role: 'model_1',
    system: SYSTEM_ANALYST,
    prompt:
      `ICON PROMPTS:\n${icon_prompts.map((p) => `${p.factId}: ${p.prompt}`).join('\n')}\n\n` +
      'Translate each prompt into a minimal SVG icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">…</svg>, ' +
      'monochrome, using fill="currentColor" or stroke="currentColor" only, at most 8 shape elements, no text.',
    schema: {
      type: 'object',
      properties: { icons: { type: 'array', items: { type: 'object', properties: { factId: { type: 'string' }, svg: { type: 'string' } }, required: ['factId', 'svg'] } } },
      required: ['icons'],
    },
  });
  const byId = Object.fromEntries((out.icons || []).map((i) => [i.factId, sanitizeSvg(i.svg)]));
  return { icons: icon_prompts.map((p) => ({ factId: p.factId, svg: byId[p.factId] || FALLBACK_ICON })) };
}

// ---------- style spec (r10) schema + validation, shared by P3 and P4 ----------
const STYLE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    subtitle: { type: 'string' },
    palette: {
      type: 'object',
      properties: { background: { type: 'string' }, primary: { type: 'string' }, secondary: { type: 'string' }, accent: { type: 'string' }, text: { type: 'string' } },
      required: ['background', 'primary', 'secondary', 'accent', 'text'],
    },
    font: { type: 'string', enum: ['sans-serif', 'serif', 'rounded', 'monospace', 'condensed'] },
    tone: { type: 'string', enum: TONES },
    illustration_prompts: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'subtitle', 'palette', 'font', 'tone', 'illustration_prompts'],
};
const DEFAULT_PALETTE = { background: '#FFFFFF', primary: '#1F3A5F', secondary: '#4A90C2', accent: '#F2A541', text: '#1A1A1A' };
export function validateStyleSpec(s) {
  const palette = {};
  for (const k of Object.keys(DEFAULT_PALETTE)) palette[k] = HEX.test(s?.palette?.[k] || '') ? s.palette[k].toUpperCase() : DEFAULT_PALETTE[k];
  return {
    title: clampStr(s?.title, 80) || 'Untitled infographic',
    subtitle: clampStr(s?.subtitle, 140),
    palette,
    font: STYLE_SCHEMA.properties.font.enum.includes(s?.font) ? s.font : 'sans-serif',
    tone: TONES.includes(s?.tone) ? s.tone : 'formal',
    illustration_prompts: (s?.illustration_prompts || []).map((p) => clampStr(p, 200)).filter(Boolean).slice(0, 3),
  };
}

// ---------- P3 [model_1 generate]~: r3 + r5 + r8 -> r10 style_spec ----------
export async function generateStyleSpec({ sections, facts, icon_prompts }) {
  const out = await callModel({
    role: 'model_1',
    system: SYSTEM_ANALYST,
    prompt:
      `SECTIONS:\n${sections.map((s) => `${s.id}: ${s.heading} — ${s.text}`).join('\n')}\n\n` +
      `FACTS:\n${facts.map((f) => `${f.id}: ${f.text}`).join('\n')}\n\n` +
      `ICON PROMPTS:\n${icon_prompts.map((p) => `${p.factId}: ${p.prompt}`).join('\n')}\n\n` +
      'Design the visual style of the infographic. Give a title (at most 8 words), a subtitle (at most 16 words), ' +
      'a palette of five #RRGGBB colours with sufficient text/background contrast, a font family, a tone, ' +
      'and 1 to 3 illustration prompts for decorative illustrations (header art, section spot illustrations) that match the icons.',
    schema: STYLE_SCHEMA,
  });
  return { style_spec: validateStyleSpec(out) };
}

// ---------- P3 [model_2 generate]~: r10 style_spec -> r11 illustrations* ----------
export async function generateIllustrations({ style_spec, icon_prompts = [] }) {
  const prompts = style_spec.illustration_prompts?.length ? style_spec.illustration_prompts : [`header illustration for "${style_spec.title}"`];
  const out = await callModel({
    role: 'model_2',
    system: SYSTEM_ILLUSTRATOR,
    prompt:
      `STYLE SPEC:\n${JSON.stringify({ title: style_spec.title, subtitle: style_spec.subtitle, palette: style_spec.palette, tone: style_spec.tone }, null, 2)}\n\n` +
      `ICON PROMPTS USED ELSEWHERE IN THE INFOGRAPHIC (for visual consistency):\n${icon_prompts.map((p) => `- ${p.prompt}`).join('\n') || '(none)'}\n\n` +
      `ILLUSTRATION PROMPTS:\n${prompts.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\n` +
      'Draw one SVG per prompt with viewBox="0 0 400 300", using only colours from the palette, flat style, at most 40 elements, no text.',
    schema: {
      type: 'object',
      properties: { illustrations: { type: 'array', items: { type: 'object', properties: { prompt: { type: 'string' }, svg: { type: 'string' } }, required: ['prompt', 'svg'] } } },
      required: ['illustrations'],
    },
  });
  const illustrations = (out.illustrations || [])
    .map((il, i) => ({ id: `il${i + 1}`, prompt: prompts[i] || il.prompt, svg: sanitizeSvg(il.svg) }))
    .filter((il) => il.svg)
    .slice(0, 3);
  if (!illustrations.length) throw new Error('Illustrator returned no valid SVG.');
  return { illustrations };
}

// ---------- P4 [model_1 generate]~: r10 + r3 + r12 tone -> r10, r3 (loop) ----------
export async function restyle({ style_spec, sections, tone }) {
  if (!TONES.includes(tone)) throw new Error(`Tone must be one of ${TONES.join(', ')}`);
  const out = await callModel({
    role: 'model_1',
    system: SYSTEM_ANALYST,
    prompt:
      `TARGET TONE: ${tone}\n\nCURRENT STYLE SPEC:\n${JSON.stringify(style_spec, null, 2)}\n\n` +
      `CURRENT SECTIONS:\n${sections.map((s) => `${s.id}: ${s.heading} — ${s.text}`).join('\n')}\n\n` +
      `Rewrite the style spec (title, subtitle, palette, font, illustration prompts) and every section heading and text so that they consistently convey a ${tone} tone. ` +
      'Keep the meaning and every number unchanged. Keep the same section ids and count. Set tone to the target tone.',
    schema: {
      type: 'object',
      properties: {
        style_spec: STYLE_SCHEMA,
        sections: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, heading: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'heading', 'text'] } },
      },
      required: ['style_spec', 'sections'],
    },
  });
  const byId = Object.fromEntries((out.sections || []).map((s) => [s.id, s]));
  const newSections = sections.map((s) => ({
    id: s.id,
    heading: clampStr(byId[s.id]?.heading, 60) || s.heading,
    text: clampStr(byId[s.id]?.text, 480) || s.text,
  }));
  const spec = validateStyleSpec(out.style_spec);
  spec.tone = tone;
  return { style_spec: spec, sections: newSections };
}
