// One function per model operation in the design. Each builds its prompt only from the representations
// in the state that precedes it, and validates its output against the representation's constraints.
import { callModel } from './provider.js';
import { sanitizeSvg } from './svg.js';

const M = {
  model_1: process.env.MODEL_1 || 'sonnet', // translate: image -> caption
  model_2: process.env.MODEL_2 || 'sonnet', // generate: idea descriptions
  model_3: process.env.MODEL_3 || 'haiku',  // extract: keywords
  model_4: process.env.MODEL_4 || 'sonnet', // generate: visual (SVG)
  model_5: process.env.MODEL_5 || 'sonnet', // modify: blend reference into idea
  model_6: process.env.MODEL_6 || 'sonnet', // modify: refine idea by instruction
};

export const SCORE_MIN = 1;
export const SCORE_MAX = 10;
export const MAX_CANDIDATES = 6;

/** creative_scores: 1..6 integers in [1,10]. Throws on invalid input. */
export function validateScores(scores) {
  if (!Array.isArray(scores) || scores.length < 1 || scores.length > MAX_CANDIDATES) {
    throw new HttpError(400, `creative_scores must have 1–${MAX_CANDIDATES} values`);
  }
  return scores.map((s) => {
    const n = Number(s);
    if (!Number.isInteger(n) || n < SCORE_MIN || n > SCORE_MAX) throw new HttpError(400, 'each creative score must be an integer 1–10');
    return n;
  });
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${name} is required`);
  return value.trim();
}

const SCORE_GUIDE = `Creative score scale (one score per output, in order):
1–3 = conventional, safe, close to the obvious reading of the request;
4–6 = fresh but familiar, one surprising element;
7–8 = bold, unexpected composition, metaphor or style;
9–10 = radical, surreal, far from the obvious, while still answering the request.`;

const DESCRIPTIONS_SCHEMA = {
  type: 'object',
  properties: { descriptions: { type: 'array', items: { type: 'string' } } },
  required: ['descriptions'],
};

const DESCRIPTION_RULES = `Each description is 2–4 sentences of concrete, visual prose describing a single image: subject, composition, setting, colours, style and mood. No lists, no titles, no numbering.`;

async function describeWithScores({ role, system, body, scores }) {
  const prompt = `${body}\n\n${SCORE_GUIDE}\n\nScores: ${JSON.stringify(scores)}\nCOUNT=${scores.length}\nReturn exactly ${scores.length} descriptions, the i-th written at creative score scores[i].`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel({ system: `${system}\n${DESCRIPTION_RULES}`, prompt, schema: DESCRIPTIONS_SCHEMA, model: M[role] });
    const list = (out.descriptions || []).map((d) => String(d).trim()).filter(Boolean);
    if (list.length >= scores.length) return list.slice(0, scores.length).map((description, i) => ({ description, score: scores[i] }));
  }
  throw new HttpError(502, `${role} returned the wrong number of descriptions`);
}

/** model_2 generate~ : design_instruction (+ image_caption) + creative_scores -> idea_descriptions*  (processes 1, 2)
 *  and idea_description + next_scene_instruction + creative_scores -> next_idea_descriptions* (process 7). */
export async function model2Generate({ designInstruction, imageCaption, ideaDescription, nextSceneInstruction, scores }) {
  scores = validateScores(scores);
  const system = 'You are an imaginative visual concept artist who proposes distinct image ideas for a designer.';
  let body;
  if (nextSceneInstruction !== undefined) {
    body = `Current scene:\n${requireText(ideaDescription, 'idea_description')}\n\nWhat should happen next:\n${requireText(nextSceneInstruction, 'next_scene_instruction')}\n\nPropose ideas for the NEXT scene that follows the current one. Keep characters, setting and visual style continuous with the current scene unless the instruction says otherwise.`;
  } else {
    body = `Design instruction:\n${requireText(designInstruction, 'design_instruction')}`;
    if (imageCaption !== undefined) body += `\n\nThe designer supplied a starting image, described as:\n${requireText(imageCaption, 'image_caption')}\nBuild on this image: keep what makes it recognisable and develop it according to the instruction.`;
    body += '\n\nPropose distinct image ideas for this design.';
  }
  return describeWithScores({ role: 'model_2', system, body, scores });
}

/** model_5 modify~ : idea_description + search_keyword + reference_caption + creative_scores -> combined_descriptions* (process 5) */
export async function model5Modify({ ideaDescription, searchKeyword, referenceCaption, scores }) {
  scores = validateScores(scores);
  const system = 'You are a visual concept artist who blends inspiration from a reference image into an existing image idea.';
  const body = `Existing idea:\n${requireText(ideaDescription, 'idea_description')}\n\nThe designer focused on the aspect "${requireText(searchKeyword, 'search_keyword')}" and picked a reference image for it, described as:\n${requireText(referenceCaption, 'reference_caption')}\n\nRewrite the existing idea so that its "${searchKeyword}" takes inspiration from the reference (its form, colour, texture, or style), keeping the rest of the idea intact. Higher scores may let the reference influence the whole image more freely.`;
  return describeWithScores({ role: 'model_5', system, body, scores });
}

/** model_6 modify~ : idea_description + refinement_instruction + creative_scores -> instruction_refined_descriptions* (process 6) */
export async function model6Modify({ ideaDescription, refinementInstruction, scores }) {
  scores = validateScores(scores);
  const system = 'You are a careful visual concept artist who revises an image idea according to the designer\'s feedback.';
  const body = `Current idea:\n${requireText(ideaDescription, 'idea_description')}\n\nRequested change:\n${requireText(refinementInstruction, 'refinement_instruction')}\n\nRevise the idea to satisfy the requested change. Keep everything the request does not touch. Higher scores may interpret the request more inventively.`;
  return describeWithScores({ role: 'model_6', system, body, scores });
}

/** keywords must appear verbatim (case-insensitive) in their description; deduplicated; at most 6. */
export function validateKeywords(description, keywords) {
  const lower = description.toLowerCase();
  const seen = new Set();
  const kept = [];
  for (const k of keywords || []) {
    const kw = String(k).trim().replace(/^[\s"'.,;:]+|[\s"'.,;:]+$/g, '');
    const key = kw.toLowerCase();
    if (!kw || seen.has(key) || !lower.includes(key)) continue;
    seen.add(key);
    kept.push(kw);
    if (kept.length === 6) break;
  }
  return kept;
}

/** model_3 extract : descriptions* -> keywords* (one list per description). Not generative: outputs are checked against the text. */
export async function model3Extract({ descriptions }) {
  if (!Array.isArray(descriptions) || !descriptions.length) throw new HttpError(400, 'descriptions are required');
  descriptions = descriptions.map((d) => requireText(d, 'description'));
  const schema = {
    type: 'object',
    properties: { keywords: { type: 'array', items: { type: 'array', items: { type: 'string' } } } },
    required: ['keywords'],
  };
  const prompt = `For each numbered description, extract 3–6 keywords naming its key visual elements (subjects, objects, materials, style, setting). Each keyword must be a word or short phrase copied VERBATIM from that description. COUNT=${descriptions.length}\n\n${descriptions.map((d, i) => `${i + 1}. ${d}`).join('\n')}\n\nReturn one keyword list per description, in order.`;
  const out = await callModel({ system: 'You extract keywords from text. You never invent words that are not in the text.', prompt, schema, model: M.model_3 });
  return descriptions.map((d, i) => {
    const kept = validateKeywords(d, (out.keywords || [])[i]);
    return kept.length ? kept : fallbackKeywords(d);
  });
}

const STOP = new Set('a an the and with of in on at to for from by into over under its their this that is are as while which who'.split(' '));
function fallbackKeywords(text) {
  const words = text.match(/[A-Za-z][A-Za-z-]{3,}/g) || [];
  return [...new Set(words.filter((w) => !STOP.has(w.toLowerCase())))].slice(0, 4);
}

/** model_4 generate~ : description + keywords -> visual (an SVG illustration, sanitized). */
export async function model4Generate({ description, keywords = [] }) {
  description = requireText(description, 'description');
  const schema = { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] };
  const prompt = `Draw this idea as a single self-contained SVG illustration.\n\nDescription:\n${description}\n\nMake sure these elements are clearly visible: ${keywords.join(', ') || '(none given)'}\n\nRequirements: root <svg> with xmlns and viewBox="0 0 512 384"; use shapes, paths, gradients and filters only; no text elements, no external images, no scripts, no CSS @import. Aim for a rich, coloured, illustrative composition (backgrounds, lighting, depth), not an icon.`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel({ system: 'You are an illustrator who draws expressive scenes in hand-written SVG.', prompt, schema, model: M.model_4 });
    const svg = sanitizeSvg(out.svg || '');
    if (svg) return svg;
  }
  throw new HttpError(502, 'model_4 did not return a valid SVG');
}

/** model_1 translate~ : image (visual) -> caption (language). Used for input_image (process 2) and reference_image (process 5). */
export async function model1Translate({ imagePath, purpose = 'input' }) {
  const schema = { type: 'object', properties: { caption: { type: 'string' } }, required: ['caption'] };
  const focus = purpose === 'reference'
    ? 'Describe it as visual inspiration: shapes, materials, colours, textures, lighting and style.'
    : 'Describe its subject, composition, colours, style and mood.';
  const prompt = `Write a 2–4 sentence visual caption for the image. ${focus} Describe only what is visible.`;
  const out = await callModel({ system: 'You write precise, visual image captions.', prompt, schema, model: M.model_1, imagePaths: [imagePath] });
  const caption = String(out.caption || '').trim();
  if (!caption) throw new HttpError(502, 'model_1 returned an empty caption');
  return caption;
}
