// One function per model transformation in design.json.
// Each prompt is built only from the representations in the state that precedes the step.
import { callModel } from './provider.js';
import { emotionLabels } from './emotions.js';
import * as v from './validate.js';

const THERAPY_SYSTEM =
  'You are model_1, the language model inside a therapist-led app for imagery rehearsal therapy of nightmares. ' +
  'A therapist operates the app together with a client. Be gentle, concrete and non-judgemental. ' +
  'Never diagnose, never add frightening detail, and write in the client\'s own language and in second person where a narrative addresses the client. ' +
  'Answer only with the requested JSON.';

const IMAGE_SYSTEM =
  'You are model_2, a text-to-image model. You render a prompt as one self-contained SVG illustration. ' +
  'Use viewBox="0 0 768 768", layered shapes, gradients and soft dreamlike colours; depict the scene, its characters and setting recognisably. ' +
  'No text, no letters, no <script>, no external references, no <image> or <foreignObject>. Keep the SVG under 12000 characters. ' +
  'Answer only with the requested JSON.';

const str = { type: 'string' };
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

// ---------- process 1 ----------

/** [model_1 modify]~  nightmare_text_1 -> nightmare_text_1 + dream_scene_1 */
export async function condenseNightmare({ nightmare_text }) {
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({ dream_scene: str }),
    prompt:
      `The client recounted this nightmare:\n"""\n${nightmare_text}\n"""\n\n` +
      'Condense it into a short summary of the storyline (3–6 sentences, present tense, in order of events). ' +
      'Keep the client\'s key details; do not interpret or add anything.',
  });
  return v.text(out.dream_scene, 'dream_scene', { min: 20, max: 3000 });
}

const ELEMENT_KINDS = ['person', 'place', 'object', 'event', 'feeling'];

/** [model_1 extract]  nightmare_text_1 + dream_scene_1 -> dream_elements_1* */
export async function extractDreamElements({ nightmare_text, dream_scene }) {
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({
      elements: { type: 'array', minItems: 3, maxItems: 14, items: obj({ kind: { type: 'string', enum: ELEMENT_KINDS }, text: str }) },
    }),
    prompt:
      `Original account:\n"""\n${nightmare_text}\n"""\n\nCondensed dream scene:\n"""\n${dream_scene}\n"""\n\n` +
      'Extract the key dream elements: the people, places, objects and events (and a strong feeling only if it is a distinct element). ' +
      'Each element is a short noun phrase of at most 8 words, taken from the dream. 5–12 elements, no duplicates.',
  });
  const items = v.list(out.elements, 'dream_elements', { min: 1, max: 20 })
    .filter((e) => e && ELEMENT_KINDS.includes(e.kind) && typeof e.text === 'string' && e.text.trim())
    .map((e, i) => ({ id: `e${i + 1}`, kind: e.kind, text: e.text.trim().slice(0, 120) }));
  return v.list(items, 'dream_elements');
}

// ---------- process 2 ----------

/** [model_1 generate]~  dream_scene + selected_elements + initial_emotions + associations + waking_triggers -> positive_suggestions* */
export async function suggestPositiveChanges(s) {
  const elements = s.dream_elements.filter((e) => s.selected_elements.includes(e.id)).map((e) => `- ${e.text} (${e.kind})`).join('\n');
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({
      suggestions: {
        type: 'array', minItems: 6, maxItems: 16,
        items: obj({ kind: { type: 'string', enum: ['word', 'alternative'] }, text: str, replaces: str }),
      },
    }),
    prompt:
      `Dream scene:\n"""\n${s.dream_scene}\n"""\n` +
      `Elements the client marked as most important:\n${elements}\n` +
      `Emotions the client feels about the nightmare: ${emotionLabels(s.initial_emotions)}\n` +
      `Therapist's notes on associations with past experiences:\n${s.associations}\n` +
      `Possible waking-life triggers:\n${s.waking_triggers}\n\n` +
      'Suggest ideas the client could use to change the nightmare into a positive dream:\n' +
      '- kind "word": 4–6 single positive words or short phrases describing a desired feeling or quality (e.g. "safe", "warm light"); set replaces to "".\n' +
      '- kind "alternative": 4–8 alternative dream elements, each a short phrase that transforms one important element; set replaces to the element it transforms.\n' +
      'Suggestions must be positive, empowering, gentle and plausible within the dream world.',
  });
  const items = v.list(out.suggestions, 'positive_suggestions')
    .filter((x) => x && typeof x.text === 'string' && x.text.trim())
    .map((x, i) => ({ id: `p${i + 1}`, kind: x.kind === 'word' ? 'word' : 'alternative', text: x.text.trim().slice(0, 160), replaces: (x.replaces || '').trim().slice(0, 120) }));
  return v.list(items, 'positive_suggestions');
}

/** [model_1 generate]~  dream_scene + initial_emotions + selected_changes + reprocess_instruction -> reprocessed_ending */
export async function generateReprocessedEnding(s) {
  const changes = s.positive_suggestions.filter((p) => s.selected_changes.includes(p.id))
    .map((p) => `- ${p.text}${p.replaces ? ` (instead of: ${p.replaces})` : ''}`).join('\n');
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({ reprocessed_ending: str }),
    prompt:
      `Original dream scene:\n"""\n${s.dream_scene}\n"""\n` +
      `Emotions the nightmare evoked: ${emotionLabels(s.initial_emotions)}\n` +
      `Changes the client chose:\n${changes}\n` +
      `Therapist's description of the intended changes:\n"""\n${s.reprocess_instruction}\n"""\n\n` +
      'Rewrite the dream so that it turns positive: keep the beginning recognisable, then follow the intended changes to a calm, safe, ' +
      'empowering ending. 120–220 words, present tense, second person ("you"). No threat may remain unresolved.',
  });
  return v.text(out.reprocessed_ending, 'reprocessed_ending', { min: 40, max: 4000 });
}

/** [model_1 expand]~  dream_scene + initial_emotions + reprocess_instruction + reprocessed_ending -> image_prompt */
export async function expandImagePrompt(s) {
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({ image_prompt: str }),
    prompt:
      `Original dream scene:\n"""\n${s.dream_scene}\n"""\n` +
      `Emotions to move away from: ${emotionLabels(s.initial_emotions)}\n` +
      `Therapist's description of the intended changes:\n"""\n${s.reprocess_instruction}\n"""\n` +
      `Reprocessed, positive dream:\n"""\n${s.reprocessed_ending}\n"""\n\n` +
      'Write one prompt for a text-to-image model that depicts the key moment of the reprocessed, positive dream: ' +
      'subject, setting, composition, lighting, colour palette and mood. 40–90 words, a single paragraph, ' +
      'no frightening imagery, no text in the image.',
  });
  return v.text(out.image_prompt, 'image_prompt', { min: 20, max: 1500 });
}

/** [model_2 generate]~  image_prompt -> one dream image (SVG stand-in for a text-to-image model). */
export async function generateImage(prompt, variant = 0) {
  const out = await callModel({
    actor: 'model_2',
    system: IMAGE_SYSTEM,
    schema: obj({ svg: str, caption: str }),
    prompt:
      `Prompt:\n"""\n${prompt}\n"""\n\n` +
      `This is candidate ${variant + 1}; vary composition and palette from other candidates (seed ${Math.floor(Math.random() * 1e6)}). ` +
      'Return the SVG and a one-sentence caption of what the picture shows.',
  });
  return { svg: v.sanitizeSvg(out.svg), caption: v.text(out.caption, 'caption', { max: 400 }) };
}

// ---------- process 3 ----------

/** [model_1 modify]~  image_prompt_1 + dream_images_1* + image_feedback_1 -> image_prompt_2 */
export async function reviseImagePrompt({ prompt, images, feedback }) {
  const shown = images.map((im, i) => `${i + 1}. ${im.caption || '(not generated)'}`).join('\n');
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({ image_prompt: str }),
    prompt:
      `Current text-to-image prompt:\n"""\n${prompt}\n"""\n` +
      `The images it produced show:\n${shown}\n` +
      `The therapist's feedback (informed by the client) on how the images miss the intended positive dream:\n"""\n${feedback}\n"""\n\n` +
      'Revise the prompt so the next images match the intent. Keep everything that the feedback does not ask to change. ' +
      '40–90 words, a single paragraph, no frightening imagery, no text in the image.',
  });
  return v.text(out.image_prompt, 'image_prompt', { min: 20, max: 1500 });
}

// ---------- process 4 ----------

/** [model_1 generate]~  chosen_dream_image + dream_scene + initial_emotions + reprocess_instruction + reprocessed_ending -> meditation_text */
export async function generateMeditation(s, chosenCaption) {
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({ meditation_text: str }),
    prompt:
      `Original nightmare (summary):\n"""\n${s.dream_scene}\n"""\n` +
      `Negative emotions the nightmare evoked: ${emotionLabels(s.initial_emotions)}\n` +
      `Desired changes (therapist):\n"""\n${s.reprocess_instruction}\n"""\n` +
      `Reprocessed, positive dream:\n"""\n${s.reprocessed_ending}\n"""\n` +
      `The client's chosen dream image shows: ${chosenCaption}\n\n` +
      'Write a personalised guided meditation script that the therapist will read aloud while the client looks at the chosen image. ' +
      'Structure: settling and breathing; gently entering the beginning of the dream; moving through the changes into the positive dream; ' +
      'resting in the image and the feelings of safety; returning to the room. 300–450 words, second person, calm short sentences, ' +
      'paragraphs separated by blank lines, optional pauses written as "(pause)". Mention the frightening parts only briefly and never vividly.',
  });
  return v.text(out.meditation_text, 'meditation_text', { min: 100, max: 8000 });
}

// ---------- process 5 ----------

/** [model_1 decompose]~  meditation_text -> scene_segments* (4–7) */
export async function decomposeScenes({ meditation_text }) {
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({ scenes: { type: 'array', minItems: 4, maxItems: 7, items: obj({ title: str, text: str }) } }),
    prompt:
      `Revised dream narrative (meditation script):\n"""\n${meditation_text}\n"""\n\n` +
      'Divide the dream story told in this script into 4 to 7 scenes for a picture book the client can revisit. ' +
      'Leave out the breathing and returning-to-the-room parts. For each scene give a short title (max 6 words) and 1–3 sentences ' +
      'of storybook text in second person. The last scene must be calm and positive.',
  });
  const scenes = v.list(out.scenes, 'scene_segments', { min: 4, max: 7 })
    .map((x) => ({ title: v.text(x.title, 'scene title', { max: 120 }), text: v.text(x.text, 'scene text', { max: 1200 }) }));
  return scenes;
}

/** [model_1 expand]~  scene_segments* -> scene_segments* + book_image_prompts* (one per scene) */
export async function expandBookPrompts({ scene_segments }) {
  const list = scene_segments.map((x, i) => `${i + 1}. ${x.title}: ${x.text}`).join('\n');
  const out = await callModel({
    actor: 'model_1',
    system: THERAPY_SYSTEM,
    schema: obj({ prompts: { type: 'array', minItems: scene_segments.length, maxItems: scene_segments.length, items: str } }),
    prompt:
      `Picture-book scenes:\n${list}\n\n` +
      `Write exactly ${scene_segments.length} detailed illustration prompts, one per scene and in the same order, for a text-to-image model. ` +
      'Use one consistent illustration style and keep recurring characters and places visually consistent across prompts (repeat their descriptions). ' +
      '40–80 words each, gentle and positive, no text in the images.',
  });
  const prompts = v.list(out.prompts, 'book_image_prompts', { min: scene_segments.length, max: scene_segments.length });
  return prompts.map((p) => v.text(p, 'book image prompt', { min: 10, max: 1500 }));
}
