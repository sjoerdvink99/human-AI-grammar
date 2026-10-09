// [model …] steps from the design. One prompt per operation, built only from the
// representations in the state that precedes the step.
import { callModel } from './provider.js';
import {
  parseJsonOutput, validateConcepts, validatePlan, validateStory, validateMatches,
  validateVisualDesign, validatePages, validateSvg, ValidationError,
} from './schemas.js';

const JSON_ONLY = 'Respond with a single JSON object and nothing else: no prose, no code fences.';

/** Call a model and validate; on invalid output retry once with the error appended. */
async function callValidated(role, system, prompt, validate) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was rejected: ${lastErr.message}. Try again and follow the format exactly.`;
    const text = await callModel(role, { system, prompt: p });
    try {
      return validate(text);
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      lastErr = e;
    }
  }
  throw lastErr;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try { results[i] = { ok: true, value: await fn(items[i], i) }; }
      catch (e) { results[i] = { ok: false, error: e.message }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// ---------------- Process 1 ----------------

/** P1.1 [model_1 extract]~ : r1 source → r2 concepts */
export function extractConcepts({ source }) {
  const system = 'You are a curriculum designer who reads learning material and lists the concepts it teaches. ' + JSON_ONLY;
  const prompt = `Learning material:\n"""\n${source}\n"""\n\nList the 3 to 8 distinct concepts a child could learn from this material, using only what the material supports.\nJSON shape: {"topic": string, "concepts": [{"id": short-kebab-id, "name": string, "explanation": one or two sentences in plain words}]}`;
  return callValidated('model_1', system, prompt, (t) => validateConcepts(parseJsonOutput(t)));
}

/** P1.3 [model_1 generate]~ : r1 + r3 focus (from r2) → r4 plan */
export function generatePlan({ source, concepts, focus }) {
  const concept = concepts.concepts.find((c) => c.id === focus);
  if (!concept) throw new ValidationError('focus must be one of the extracted concepts');
  const system = "You are a children's author who plans short educational picture-book stories. " + JSON_ONLY;
  const prompt = `Source material:\n"""\n${source}\n"""\n\nTopic: ${concepts.topic}\nConcept the story must teach: ${concept.name} — ${concept.explanation}\n\nPlan a short story in which the characters discover this concept through events, not lectures. Keep facts consistent with the source.\nJSON shape: {"title": string, "audienceAge": integer 3-12, "learningGoal": one sentence, "setting": string, "characters": [string "Name — short description"], "beats": [string, 4 to 7 story beats in order, at least one of which shows the concept clearly]}`;
  return callValidated('model_1', system, prompt, (t) => validatePlan(parseJsonOutput(t)));
}

/** P1.6 [model_1 generate]~ : r5 storyPrompt → r6 story */
export function generateStory({ storyPrompt }) {
  const system = "You are a children's author. Write warm, vivid, accurate stories. Output only the story text.";
  return callValidated('model_1', system, storyPrompt, validateStory);
}

/** P1.7 [model_2 match] : r4 plan + r6 story → r7* matches (spans of r6 per beat) */
export function matchStory({ plan, story }) {
  const system = 'You align a story with its plan. You never paraphrase: every quote you return is copied character-for-character from the story. ' + JSON_ONLY;
  const beats = plan.beats.map((b) => `${b.id}: ${b.summary}`).join('\n');
  const prompt = `Plan beats:\n${beats}\n\nLearning goal: ${plan.learningGoal}\n\nStory:\n"""\n${story}\n"""\n\nFor each beat, copy the one to three sentences of the story that realize it, exactly as written. If a beat is not realized anywhere, give it an empty list.\nJSON shape: {"matches": [{"beatId": "b1", "quotes": [string]}]}`;
  return callValidated('model_2', system, prompt, (t) => validateMatches(parseJsonOutput(t), story, plan.beats));
}

// ---------------- Process 2 ----------------

/** P2.1 [model_1 generate]~ : r4 plan + r6 story → r9 visual design */
export function generateVisualDesign({ plan, story }) {
  const system = "You are the art director of a children's picture book. " + JSON_ONLY;
  const prompt = `Story plan:\n${JSON.stringify(plan, null, 2)}\n\nStory:\n"""\n${story}\n"""\n\nDefine the visual design: one art style for the whole book, a palette, a concrete visual description of every main character (shape, colours, clothing, distinctive features — enough to draw them the same way every time), and the places where the story happens.\nJSON shape: {"artStyle": string, "palette": ["#rrggbb", 4 to 6 colours], "characters": [{"name": string, "appearance": string}], "settings": [{"name": string, "look": string}]}  (1-4 characters, 1-3 settings)`;
  return callValidated('model_1', system, prompt, (t) => validateVisualDesign(parseJsonOutput(t)));
}

const SVG_SYSTEM = (w, h) =>
  `You are an illustrator who draws by writing SVG code. Output exactly one complete <svg> element with xmlns="http://www.w3.org/2000/svg" and viewBox="0 0 ${w} ${h}", and nothing else. Use only shapes, paths, gradients and simple text-free drawing; no <script>, no <image>, no external references, no text labels. Keep it under 15 KB. Make it colourful, friendly and readable for children.`;

/** [model_3 generate]~ : one instruction prompt → one image (SVG). Used for r11, r12 and r15. */
export function generateImage(prompt, { width = 800, height = 600 } = {}) {
  return callValidated('model_3', SVG_SYSTEM(width, height), prompt, validateSvg);
}

/** P2.3 [model_3 generate]~ : r10* asset prompts → r11* character images + r12* setting images */
export async function generateAssets({ assetPrompts }) {
  const results = await mapLimit(assetPrompts, 3, (a) =>
    generateImage(a.prompt, a.kind === 'character' ? { width: 400, height: 500 } : { width: 800, height: 600 }));
  const all = assetPrompts.map((a, i) => ({ kind: a.kind, name: a.name, prompt: a.prompt, svg: results[i].ok ? results[i].value : null, error: results[i].ok ? null : results[i].error }));
  return {
    characterImages: all.filter((x) => x.kind === 'character'),
    settingImages: all.filter((x) => x.kind === 'setting'),
  };
}

// ---------------- Process 3 ----------------

/** P3.1 [model_1 generate]~ : r6 story + r9 design + r11* + r12* (available assets) → r13* pages */
export function generatePages({ story, design, characterImages, settingImages }) {
  const drawn = (list) => list.filter((x) => x.svg).map((x) => x.name);
  const system = "You lay out children's picture books. " + JSON_ONLY;
  const prompt = `Story:\n"""\n${story}\n"""\n\nCharacters (with finished reference art: ${drawn(characterImages).join(', ') || 'none'}):\n${design.characters.map((c) => `- ${c.name}: ${c.appearance}`).join('\n')}\n\nSettings (with finished background art: ${drawn(settingImages).join(', ') || 'none'}):\n${design.settings.map((s) => `- ${s.name}: ${s.look}`).join('\n')}\n\nSplit the story into 5 to 10 picture-book pages. Each page's text is taken from the story (lightly trimmed if needed, keep the meaning and the teaching content). For each page describe the one illustration that goes with it.\nUse character and setting names exactly as listed.\nJSON shape: {"pages": [{"text": string, "scene": string describing what the illustration shows, "characters": [names], "setting": name}]}`;
  return callValidated('model_1', system, prompt, (t) => validatePages(parseJsonOutput(t), design));
}

/** P3.3 [model_3 generate]~ : r14* page prompts → r15* page images */
export async function generatePageImages({ pagePrompts }) {
  const results = await mapLimit(pagePrompts, 3, (p) => generateImage(p.prompt));
  return pagePrompts.map((p, i) => ({ page: p.page, svg: results[i].ok ? results[i].value : null, error: results[i].ok ? null : results[i].error }));
}

/** Regenerate a single image from an (edited or unchanged) prompt. */
export async function regenerateOne({ prompt, kind }) {
  return generateImage(prompt, kind === 'character' ? { width: 400, height: 500 } : { width: 800, height: 600 });
}
