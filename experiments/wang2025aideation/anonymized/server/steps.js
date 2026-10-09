// One function per model operation in the design. Each builds its prompt only from the
// representations in the preceding state of the process and validates the output.
import { callModel as defaultCallModel } from './model.js';
import { sanitizeSvg } from './svg.js';

let callModel = defaultCallModel;
export function setModelProvider(fn) { callModel = fn; } // used by tests

// r2: instruction numeric* — validated settings
export function normalizeSettings(s = {}) {
  const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  return {
    count: Math.round(clamp(s.count, 1, 6, 4)),
    divergence: clamp(s.divergence, 0, 1, 0.5),
    detail: clamp(s.detail, 0, 1, 0.5),
  };
}

function settingsText(st) {
  const div = st.divergence < 0.34 ? 'close to each other (small variations)' : st.divergence < 0.67 ? 'moderately different from each other' : 'very different from each other (explore widely)';
  const words = Math.round(12 + st.detail * 48);
  return `Write exactly ${st.count} prompts. They should be ${div} (divergence ${st.divergence.toFixed(2)}). Each prompt should be about ${words} words long (detail ${st.detail.toFixed(2)}).`;
}

const PROMPTS_SCHEMA = {
  type: 'object',
  properties: { prompts: { type: 'array', items: { type: 'string' } } },
  required: ['prompts'],
};

function validatePrompts(out, count) {
  const prompts = (out?.prompts ?? []).map(p => String(p).trim()).filter(p => p.length >= 3);
  if (!prompts.length) throw new Error('Model returned no prompts');
  return [...new Set(prompts)].slice(0, count);
}

// model_1 translate~ : visual -> language   (r6 -> r7, r16 -> r17)
export async function describeImage({ imagePath, focus }) {
  const out = await callModel({
    role: 'model_1',
    system: 'You are an image describer. You look at a single image file and describe it as a text-to-image prompt writer would: subject, composition, style, medium, palette, lighting, mood. Be concrete and concise (2-4 sentences). Return JSON only.',
    prompt: `Read the image file at ${imagePath} and describe it.` +
      (focus ? ` Focus especially on the aspect of the image related to "${focus}" — describe how that aspect looks, so it can be transferred into another prompt.` : '') +
      ' Return {"description": "..."}.',
    schema: { type: 'object', properties: { description: { type: 'string' } }, required: ['description'] },
    imagePath,
  });
  const description = String(out?.description ?? '').trim();
  if (!description) throw new Error('Empty image description');
  return { description };
}

// model_2 generate~ : r1 (+ r7 | + r12) + r2 -> r3*   (processes 1, 2, 7)
export async function generatePrompts({ idea, imageDescription, currentPrompt, settings }) {
  const st = normalizeSettings(settings);
  let prompt = `User's idea:\n${idea}\n\n`;
  if (imageDescription) prompt += `The user attached a reference image. Its description:\n${imageDescription}\nUse it as visual reference for the prompts.\n\n`;
  if (currentPrompt) prompt += `The user is currently working from this prompt:\n${currentPrompt}\nTake the new direction above starting from this prompt.\n\n`;
  prompt += `${settingsText(st)}\nReturn {"prompts": [...]}.`;
  const out = await callModel({
    role: 'model_2',
    system: 'You are an expert text-to-image prompt writer. Given a user idea you write diverse, vivid, self-contained image prompts describing subject, setting, composition, style and mood. Never include explanations. Return JSON only.',
    prompt,
    schema: PROMPTS_SCHEMA,
  });
  return { prompts: validatePrompts(out, st.count) };
}

// model_3 extract : r3* -> r4*  (keywords per prompt; must occur verbatim in the prompt)
export async function extractKeywords({ prompts }) {
  const list = prompts.map((p, i) => `${i + 1}. ${p}`).join('\n');
  const out = await callModel({
    role: 'model_3',
    system: 'You extract keywords from image prompts. A keyword is a short phrase (1-3 words) copied verbatim from the prompt that names a subject, object, style, medium, color, lighting or mood. Return JSON only.',
    prompt: `Extract 3-8 keywords from each prompt. Copy them exactly as they appear.\n\n${list}\n\nReturn {"keywords": [[...], [...]]} with one array per prompt, in order (${prompts.length} arrays).`,
    schema: {
      type: 'object',
      properties: { keywords: { type: 'array', items: { type: 'array', items: { type: 'string' } } } },
      required: ['keywords'],
    },
  });
  return { keywords: validateKeywords(prompts, out?.keywords) };
}

// Extraction constraint enforced in code: keep only phrases present in the source prompt.
export function validateKeywords(prompts, raw) {
  return prompts.map((p, i) => {
    const lower = p.toLowerCase();
    const seen = new Set();
    return (Array.isArray(raw?.[i]) ? raw[i] : [])
      .map(k => String(k).trim())
      .filter(k => k && lower.includes(k.toLowerCase()))
      .filter(k => !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()))
      .slice(0, 10);
  });
}

// model_4 generate~ : r3 + r4 -> r5  (one SVG image per prompt)
export async function renderImage({ prompt, keywords }) {
  const out = await callModel({
    role: 'model_4',
    system: 'You are an illustrator who draws with SVG. Given an image prompt you produce one self-contained SVG illustration (viewBox="0 0 512 512") that depicts it as faithfully as possible: composition, colors, style and mood. Use gradients, shapes and paths; no text labels, no scripts, no external images or fonts. Return JSON only.',
    prompt: `Image prompt:\n${prompt}\n\nKey elements that must be visible: ${(keywords ?? []).join(', ') || '(none)'}\n\nReturn {"svg": "<svg ...>...</svg>"}.`,
    schema: { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] },
  });
  return { svg: sanitizeSvg(out?.svg) };
}

// model_5 modify~ : r12 + r14 + r17 + r2 -> r18*
export async function modifyByReference({ prompt, keyword, description, settings }) {
  const st = normalizeSettings(settings);
  const out = await callModel({
    role: 'model_5',
    system: 'You revise text-to-image prompts using a reference image. You change the part of the prompt about a selected keyword so that it takes on the look of the reference, and keep the rest of the prompt intact. Return JSON only.',
    prompt: `Current prompt:\n${prompt}\n\nSelected keyword: "${keyword}"\n\nReference image description:\n${description}\n\nRewrite the prompt so the "${keyword}" aspect follows the reference image. Keep everything unrelated to "${keyword}" as it is. ${settingsText(st)}\nReturn {"prompts": [...]}.`,
    schema: PROMPTS_SCHEMA,
  });
  return { prompts: validatePrompts(out, st.count) };
}

// model_6 modify~ : r12 + r21 + r2 -> r22*
export async function modifyByInstruction({ prompt, instruction, settings }) {
  const st = normalizeSettings(settings);
  const out = await callModel({
    role: 'model_6',
    system: 'You edit text-to-image prompts according to a user instruction. Apply the instruction and keep everything the instruction does not concern. Return JSON only.',
    prompt: `Current prompt:\n${prompt}\n\nEdit instruction:\n${instruction}\n\n${settingsText(st)}\nReturn {"prompts": [...]}.`,
    schema: PROMPTS_SCHEMA,
  });
  return { prompts: validatePrompts(out, st.count) };
}
