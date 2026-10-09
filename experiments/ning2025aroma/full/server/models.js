// One function (and one prompt) per model operation in the design.
// All of them go through callModel() in llm.js.
import { callModel } from './llm.js';
import { recipeToText } from './tools.js';

const SPOKEN_STYLE = `The listener is blind or has low vision and is cooking right now; your words will be read aloud by text-to-speech.
Speak plainly in at most three short sentences unless asked for more detail. Never rely on seeing ("look at", "as shown", colours alone);
use non-visual cues (sound, smell, touch, texture, time, temperature) and positions relative to the cook (left, right, clock positions).
No markdown, lists, emojis or headings.`;

export const EVENT_TYPES = ['recipe_step', 'ingredient', 'doneness_check', 'sensory_description', 'technique', 'safety', 'other'];
export const FOLLOWUP_TYPES = ['more_detail', 'added_sensory_info', 'disagreement', 'new_question', 'acceptance'];
export const ALIGNMENT_STATUS = ['on_track', 'missed_step', 'wrong_action', 'not_cooking', 'unclear'];

// ======================================================= process 1

/** Batch outputs refer to images by their 1-based [image N] label; fall back to position. */
const byImage = (list, i) => (Array.isArray(list) ? list.find((x) => x.image === i + 1) ?? list[i] : undefined);

/** model_1 extract~ : keyframes → visual_descriptions (one batch). */
export async function model1_extractVisual(items) {
  const out = await callModel({
    role: 'model_1',
    system: 'You are a vision-language model that describes frames of an instructional cooking video for blind cooks. Be concrete and factual: ingredients, quantities visible, tools, actions, and the state of the food (texture, colour, doneness).',
    prompt: `Each image is a key frame from a recipe video, matched to the sentence the narrator speaks at that moment.
For each image (identify it by its N in [image N]), write one or two sentences describing the cooking step and the ingredients visible, and list the ingredients you can identify.
${items.map((it, i) => `[image ${i + 1}] step ${it.index}: narrator says "${it.text}"`).join('\n')}`,
    images: items.map((it) => it.keyframePath),
    schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { image: { type: 'integer', description: 'the N of [image N]' }, description: { type: 'string' }, ingredients: { type: 'array', items: { type: 'string' } } },
            required: ['image', 'description', 'ingredients'],
          },
        },
      },
      required: ['items'],
    },
  });
  return items.map((it, i) => {
    const hit = byImage(out.items, i);
    return { index: it.index, description: String(hit?.description || '').trim(), ingredients: hit?.ingredients || [] };
  });
}

/**
 * model_2 extract~ : recipe_audio → sound_descriptions (one batch).
 * Substitute for an audio-language model: Claude reads a spectrogram image and
 * loudness features of each sentence's audio. Replace with a real audio model here.
 */
export async function model2_extractSound(items) {
  const out = await callModel({
    role: 'model_2',
    system: 'You act as an audio-language model for a cooking video. You receive spectrograms (time left→right, frequency low→high bottom→top, brightness = energy) and loudness statistics of short audio segments. Describe the environmental cooking sounds (sizzling, boiling, chopping, mixer, frying crackle, silence), separate from speech. Speech appears as harmonic bands with gaps; sizzling or frying appears as broadband high-frequency noise; chopping appears as regular vertical clicks. Say "only narration" when nothing else is likely. Do not invent sounds that the evidence does not support.',
    prompt: `For each segment (identify it by its N in [image N]), give one short sentence describing the environmental (non-speech) cooking sound and what it indicates about the food.
${items.map((it, i) => `[image ${i + 1}] step ${it.index}: narrator says "${it.text}". Features: ${JSON.stringify(it.features)}`).join('\n')}`,
    images: items.map((it) => it.spectrogramPath),
    schema: {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'object', properties: { image: { type: 'integer', description: 'the N of [image N]' }, sound: { type: 'string' } }, required: ['image', 'sound'] } } },
      required: ['items'],
    },
  });
  return items.map((it, i) => ({ index: it.index, sound: String(byImage(out.items, i)?.sound || '').trim() }));
}

// ======================================================= process 2

/** model_3 extract~ : camera frame (+ recipe) → scene_observation */
export async function model3_extractScene({ framePath, recipe }) {
  return callModel({
    role: 'model_3',
    system: 'You are the visual analysis agent of a cooking assistant for a blind cook. You see one frame from a head- or chest-mounted camera. Describe only what is visible now, factually, in at most two sentences: the cook\'s hands and action, the ingredients and utensils, and the state of food in pans or bowls (amount, colour, browning, bubbling, smoke). Mention hazards (flames, knife near fingers, handle sticking out, spill) first if present. If the frame is unclear, say so.',
    prompt: `The cook is following the recipe "${recipe.title}". Known ingredients: ${recipe.ingredients.join(', ') || 'unknown'}.\nDescribe the current cooking activity in the camera frame.`,
    images: [framePath],
  });
}

/** model_3 evaluate : scene_observation + recipe_knowledge → alignment */
export async function model3_evaluateAlignment({ recipe, scene_observation, recentHistory }) {
  const a = await callModel({
    role: 'model_3',
    system: 'You compare what a blind cook is currently doing with an instructional recipe and decide if they are on track. Only flag a deviation when the evidence is clear (e.g. a step was skipped, a wrong ingredient or amount is used, heat or timing is clearly wrong, a safety hazard). When the frame is ambiguous, use status "unclear" and should_alert false.',
    prompt: `${recipeToText(recipe)}

Recent session history (oldest first):
${recentHistory.map((h) => `- [${h.at}] ${h.kind}${h.role ? '/' + h.role : ''}: ${h.text}${h.step_index != null ? ` (step ${h.step_index}, ${h.status})` : ''}`).join('\n') || '- (none)'}

Current camera observation: ${scene_observation}

Decide which recipe step the cook is at and whether the current activity matches the recipe.`,
    schema: {
      type: 'object',
      properties: {
        step_index: { type: ['integer', 'null'], description: 'index of the recipe step the cook is at' },
        status: { type: 'string', enum: ALIGNMENT_STATUS },
        deviation: { type: 'string', description: 'what is missed or wrong; empty when on track' },
        should_alert: { type: 'boolean' },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
      },
      required: ['step_index', 'status', 'deviation', 'should_alert', 'confidence'],
    },
  });
  // Validate against the recipe (the record must refer to a real step).
  const idx = Number.isInteger(a.step_index) && recipe.steps.some((s) => s.index === a.step_index) ? a.step_index : null;
  const status = ALIGNMENT_STATUS.includes(a.status) ? a.status : 'unclear';
  const confidence = Math.max(0, Math.min(1, Number(a.confidence) || 0));
  return {
    step_index: idx,
    status,
    deviation: String(a.deviation || ''),
    should_alert: Boolean(a.should_alert) && ['missed_step', 'wrong_action'].includes(status) && confidence >= 0.6,
    confidence,
  };
}

/** model_4 generate~ : alignment → alert */
export async function model4_generateAlert({ recipe, scene_observation, alignment }) {
  const step = recipe.steps.find((s) => s.index === alignment.step_index);
  return callModel({
    role: 'model_4',
    system: `You give proactive corrective guidance to a blind cook when they miss or get a recipe step wrong. ${SPOKEN_STYLE} Start with the correction itself; be calm and specific; one or two sentences.`,
    prompt: `Recipe: ${recipe.title}
${step ? `Expected step ${step.index}: "${step.text}"${step.visual ? ` (video shows: ${step.visual})` : ''}` : ''}
What the camera sees: ${scene_observation}
Problem detected (${alignment.status}): ${alignment.deviation}
Write the spoken corrective guidance.`,
  });
}

// ======================================================= process 3

/** model_4 assign : query → event */
export async function model4_assignEvent({ query, scene_observation }) {
  const r = await callModel({
    role: 'model_4',
    system: `Classify a blind cook's spoken request into exactly one type:
recipe_step = what to do next / where am I in the recipe;
ingredient = which ingredient, how much, substitutions;
doneness_check = is it ready / does it look right / is it burning;
sensory_description = the cook reports what they hear, smell, feel or taste;
technique = how to do an action;
safety = burns, knives, fire, allergens;
other = anything else.`,
    prompt: `Current camera observation: ${scene_observation || '(none)'}\nRequest: "${query}"`,
    schema: { type: 'object', properties: { event: { type: 'string', enum: EVENT_TYPES } }, required: ['event'] },
  });
  return EVENT_TYPES.includes(r.event) ? r.event : 'other';
}

/** model_4 generate~ : grounded_prompt → answer */
export async function model4_generateAnswer(grounded_prompt) {
  return callModel({
    role: 'model_4',
    system: `You are a cooking assistant for a blind or low-vision cook, grounded in an instructional recipe video, a live camera, and the session history. ${SPOKEN_STYLE} If the camera observation and the cook's own perception disagree, trust the cook's non-visual report and say what would confirm it.`,
    prompt: grounded_prompt,
  });
}

// ======================================================= process 4

/** model_4 assign : followup_text → followup_event */
export async function model4_assignFollowupEvent({ answer, followup_text }) {
  const r = await callModel({
    role: 'model_4',
    system: `Classify a cook's spoken reply to the assistant's last answer:
more_detail = asks to explain more or repeat differently;
added_sensory_info = adds what they hear, smell, feel or taste;
disagreement = says the answer is wrong or doesn't match what they perceive;
new_question = a related new question;
acceptance = thanks, ok, got it, done, or otherwise ends the exchange.`,
    prompt: `Assistant's last answer: "${answer}"\nCook's reply: "${followup_text}"`,
    schema: { type: 'object', properties: { followup_event: { type: 'string', enum: FOLLOWUP_TYPES } }, required: ['followup_event'] },
  });
  return FOLLOWUP_TYPES.includes(r.followup_event) ? r.followup_event : 'more_detail';
}

/** model_4 modify~ : answer_n + followup → answer_n+1 */
export async function model4_modifyAnswer({ answer, followup_text, followup_event, conversation, recipe, scene_observation }) {
  const how = {
    more_detail: 'Give a more detailed, step-by-step version (up to six short sentences).',
    added_sensory_info: 'Revise the answer to take the cook\'s new sensory information into account.',
    disagreement: 'The cook disagrees. Reconsider honestly; trust their non-visual perception, correct the answer if needed, or explain how to check.',
    new_question: 'Answer the related question in the context of the conversation.',
  }[followup_event] || 'Revise the answer.';
  return callModel({
    role: 'model_4',
    system: `You revise your previous answer to a blind cook based on their follow-up. ${SPOKEN_STYLE}`,
    prompt: `${recipeToText(recipe)}

Current camera observation: ${scene_observation || '(none)'}
Conversation so far:
${conversation.map((c) => `${c.role}: ${c.text}`).join('\n')}

Previous answer: "${answer}"
Follow-up (${followup_event}): "${followup_text}"
${how}`,
  });
}

// ======================================================= process 5

/** model_4 generate~ : memory_evidence → memory_answer */
export async function model4_generateMemoryAnswer({ memory_query, memory_evidence }) {
  return callModel({
    role: 'model_4',
    system: `You answer a blind cook's questions about what happened earlier in this cooking session, using only the session log provided. Give times relative to now when helpful ("about 4 minutes ago"). If the log does not contain the answer, say so. ${SPOKEN_STYLE}`,
    prompt: `Session elapsed time now: ${memory_evidence.now}
Session log entries (oldest first):
${memory_evidence.history.map((h) => `- [${h.at}] ${h.kind}${h.role ? '/' + h.role : ''}: ${h.text}${h.step_index != null ? ` (recipe step ${h.step_index}, ${h.status})` : ''}`).join('\n') || '- (empty)'}

Question: "${memory_query}"`,
  });
}

// ======================================================= process 6

/** model_4 match : clip_query + recipe_knowledge → clip_selection */
export async function model4_matchClip({ clip_query, recipe }) {
  const r = await callModel({
    role: 'model_4',
    system: 'You find the part of a recipe video a cook asks for. Choose the sentence-level step that best matches the request; if the request spans several consecutive steps, give the last one as end_step_index.',
    prompt: `${recipeToText(recipe)}\n\nRequest: "${clip_query}"`,
    schema: {
      type: 'object',
      properties: {
        step_index: { type: 'integer' },
        end_step_index: { type: 'integer' },
        reason: { type: 'string', description: 'one short sentence spoken to the cook announcing the part, e.g. "Playing the part where the salt is added."' },
      },
      required: ['step_index', 'end_step_index', 'reason'],
    },
  });
  const first = recipe.steps.find((s) => s.index === r.step_index);
  if (!first) throw Object.assign(new Error('No matching segment found in the recipe video.'), { status: 422 });
  const last = recipe.steps.find((s) => s.index === r.end_step_index && s.index >= first.index && s.index - first.index <= 5) || first;
  return { step_index: first.index, end_step_index: last.index, start: first.start, end: last.end, text: recipe.steps.filter((s) => s.index >= first.index && s.index <= last.index).map((s) => s.text).join(' '), reason: String(r.reason || '') };
}
