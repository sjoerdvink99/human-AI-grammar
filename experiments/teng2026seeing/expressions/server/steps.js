// Model steps of the design. One prompt per operation, built only from the
// representations present in the state preceding that operation.
import { z } from 'zod';
import { callModel } from './llm.js';
import { EMBEDDING_DIMS } from './tools.js';

// ---------- model roles (distinct configurations) ----------
const MODEL_1_SYSTEM =
  'You are model_1, an object detector for an egocentric (first-person) camera. You only report physical objects that are visible. Coordinates are normalized to the image: x,y = top-left corner, w,h = width,height, all in 0..1.';
const MODEL_2_SYSTEM =
  'You are model_2, the reasoning core of a proactive, wearable assistant that sees what the user sees and knows where they look. ' +
  'It keeps a memory of "object cards" about objects the user has encountered. Be concise, concrete, and avoid unnecessary interruptions. Never invent memory that is not given to you.';
const MODEL_3_SYSTEM =
  'You are model_3, an object encoder. You map an object description to a fixed vector of named semantic dimensions, each a number from 0 to 1. Be consistent: the same kind of object must always get nearly the same vector.';

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));
const str = z.string().catch('');
const strArr = z.array(z.string()).catch([]);

async function ask(system, prompt, schema, zod, images) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { output, meta } = await callModel({ system, prompt, schema, images });
      return { output: zod.parse(output), meta };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// ---------- 1. [model_1 extract]: video_stream -> object_detections* ----------
const detectionsSchema = {
  type: 'object',
  properties: {
    detections: {
      type: 'array', maxItems: 12,
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' }, description: { type: 'string' },
          confidence: { type: 'number' },
          bbox: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
        },
        required: ['label', 'bbox', 'confidence', 'description'],
      },
    },
  },
  required: ['detections'],
};
const detectionsZ = z.object({
  detections: z.array(z.object({
    label: z.string().min(1), description: str, confidence: z.number().catch(0.5),
    bbox: z.array(z.number()).length(4),
  })),
});

export async function model1Extract({ frame }) {
  const prompt =
    'Detect up to 12 distinct physical objects in the image (ignore the person\'s own face unless nothing else is visible). ' +
    'For each give a short lowercase label (e.g. "mug", "phone", "keys"), a one-sentence visual description, a confidence 0..1, and bbox [x,y,w,h] normalized to the image.';
  const { output, meta } = await ask(MODEL_1_SYSTEM, prompt, detectionsSchema, detectionsZ, [frame]);
  const object_detections = output.detections.map((d, i) => {
    let [x, y, w, h] = d.bbox.map(clamp01);
    w = Math.min(w, 1 - x); h = Math.min(h, 1 - y);
    return { id: `det_${i + 1}`, label: d.label.toLowerCase(), description: d.description, confidence: clamp01(d.confidence), bbox: [x, y, w, h] };
  }).filter((d) => d.bbox[2] > 0.01 && d.bbox[3] > 0.01);
  return { object_detections, meta };
}

// ---------- 4. [model_2 extract]~: video + detections + instruction + attention -> current_state ----------
const currentStateSchema = {
  type: 'object',
  properties: {
    focus_object: {
      type: 'object',
      properties: { label: { type: 'string' }, description: { type: 'string' }, visual_attributes: { type: 'array', items: { type: 'string' } } },
      required: ['label', 'description', 'visual_attributes'],
    },
    scene: { type: 'string' }, user_activity: { type: 'string' }, user_intent: { type: 'string' }, instruction: { type: 'string' },
  },
  required: ['focus_object', 'scene', 'user_activity', 'user_intent', 'instruction'],
};
const currentStateZ = z.object({
  focus_object: z.object({ label: z.string().min(1), description: str, visual_attributes: strArr }),
  scene: str, user_activity: str, user_intent: str, instruction: str,
});

export async function model2Extract({ frame, object_detections, user_instruction, attention_event }) {
  const prompt =
    `The image is what the user currently sees.\n` +
    `Detected objects: ${JSON.stringify(object_detections)}\n` +
    `Attention event (what the user is focusing on): ${JSON.stringify(attention_event)}\n` +
    `What the user said (may be empty): ${JSON.stringify(user_instruction || '')}\n\n` +
    'Describe the current state: the focus object (the attended object; describe its visible, identifying details precisely so it can be recognised again later), ' +
    'the scene, what the user appears to be doing, their likely intent, and the instruction (restate what they asked, or "" if they said nothing).';
  return renameOut(await ask(MODEL_2_SYSTEM, prompt, currentStateSchema, currentStateZ, [frame]), 'current_state');
}

// ---------- 5. [model_3 translate]: current_state -> object_embedding ----------
const embeddingSchema = {
  type: 'object',
  properties: Object.fromEntries(EMBEDDING_DIMS.map((d) => [d, { type: 'number' }])),
  required: EMBEDDING_DIMS,
};
const embeddingZ = z.object(Object.fromEntries(EMBEDDING_DIMS.map((d) => [d, z.number().catch(0)])));

export async function model3Embed({ current_state }) {
  const f = current_state.focus_object;
  const prompt =
    `Object: ${f.label}\nDescription: ${f.description}\nVisual attributes: ${f.visual_attributes.join(', ')}\n\n` +
    'Score the object on every dimension from 0 (not at all) to 1 (fully). Use only the object information above.';
  const { output, meta } = await ask(MODEL_3_SYSTEM, prompt, embeddingSchema, embeddingZ);
  return { object_embedding: EMBEDDING_DIMS.map((d) => +clamp01(output[d]).toFixed(3)), dims: EMBEDDING_DIMS, meta };
}

// ---------- 7. [model_2 compose]~: current_state + memory_match -> contextual_state ----------
const contextualSchema = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    focus_object: { type: 'string' },
    is_known_object: { type: 'boolean' },
    matched_card_id: { type: 'string', description: 'card id, or empty string if none' },
    recalled_facts: { type: 'array', items: { type: 'string' } },
    user_need: { type: 'string' },
    urgency: { type: 'string', enum: ['low', 'medium', 'high'] },
    should_interrupt: { type: 'boolean' },
  },
  required: ['summary', 'focus_object', 'is_known_object', 'matched_card_id', 'recalled_facts', 'user_need', 'urgency', 'should_interrupt'],
};
const contextualZ = z.object({
  summary: str, focus_object: str, is_known_object: z.boolean().catch(false), matched_card_id: z.string().nullable().transform((v) => v || null).catch(null),
  recalled_facts: strArr, user_need: str, urgency: z.enum(['low', 'medium', 'high']).catch('low'), should_interrupt: z.boolean().catch(false),
});

export async function model2Compose({ current_state, memory_match }) {
  const { card, ...matchInfo } = memory_match;
  const cardView = card ? { ...card, embedding: undefined } : null;
  const prompt =
    `Current state: ${JSON.stringify(current_state)}\n` +
    `Memory match result: ${JSON.stringify(matchInfo)}\n` +
    `Matched object card: ${JSON.stringify(cardView)}\n\n` +
    'Compose the contextual state: integrate what is happening now with what memory says about this object. ' +
    'recalled_facts must only come from the matched card (empty if no match). Decide what the user needs and whether interrupting them is worthwhile.';
  const r = await ask(MODEL_2_SYSTEM, prompt, contextualSchema, contextualZ);
  // Enforce: memory facts only when there is a match.
  if (!memory_match.matched) Object.assign(r.output, { is_known_object: false, matched_card_id: null, recalled_facts: [] });
  else r.output.matched_card_id = memory_match.card_id;
  return renameOut(r, 'contextual_state');
}

// ---------- 8. [model_2 select]: contextual_state -> feedback_strategy ----------
export const STRATEGIES = ['stay_silent', 'inform', 'remind', 'suggest', 'warn', 'answer', 'ask_clarification'];
const strategySchema = {
  type: 'object',
  properties: { strategy: { type: 'string', enum: STRATEGIES }, modality: { type: 'string', enum: ['speech', 'ar', 'both'] }, reason: { type: 'string' } },
  required: ['strategy', 'modality', 'reason'],
};
const strategyZ = z.object({ strategy: z.enum(STRATEGIES), modality: z.enum(['speech', 'ar', 'both']).catch('both'), reason: str });

export async function model2SelectStrategy({ contextual_state }) {
  const prompt =
    `Contextual state: ${JSON.stringify(contextual_state)}\n\n` +
    'Select exactly one feedback strategy:\n' +
    '- stay_silent: nothing worth saying\n- inform: share a useful fact about the object\n- remind: recall something from memory\n' +
    '- suggest: propose an action\n- warn: point out a risk\n- answer: respond to the user\'s explicit instruction\n- ask_clarification: the request is ambiguous\n' +
    'If the user gave an instruction, prefer answer or ask_clarification. Choose the modality: speech, ar (visual only) or both.';
  return renameOut(await ask(MODEL_2_SYSTEM, prompt, strategySchema, strategyZ), 'feedback_strategy');
}

// ---------- 9. [model_2 generate]~: contextual_state + feedback_strategy -> feedback_text ----------
const textSchema = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] };
const textZ = z.object({ text: z.string() });

export async function model2Generate({ contextual_state, feedback_strategy }) {
  if (feedback_strategy.strategy === 'stay_silent') return { feedback_text: '', meta: { skipped: true } };
  const prompt =
    `Contextual state: ${JSON.stringify(contextual_state)}\nFeedback strategy: ${JSON.stringify(feedback_strategy)}\n\n` +
    'Write the feedback the assistant will say/show to the user, following the strategy. One or two short sentences, at most 25 words, natural spoken English, second person, no markdown.';
  const { output, meta } = await ask(MODEL_2_SYSTEM, prompt, textSchema, textZ);
  return { feedback_text: limitWords(output.text, 40), meta };
}

// ---------- 13. [model_2 evaluate]~: contextual_state + user_reaction -> outcome ----------
const outcomeSchema = {
  type: 'object',
  properties: {
    result: { type: 'string', enum: ['followed', 'acknowledged', 'ignored', 'rejected', 'unclear'] },
    helpfulness: { type: 'number' }, evidence: { type: 'string' },
    learned_facts: { type: 'array', items: { type: 'string' } },
  },
  required: ['result', 'helpfulness', 'evidence', 'learned_facts'],
};
const outcomeZ = z.object({
  result: z.enum(['followed', 'acknowledged', 'ignored', 'rejected', 'unclear']).catch('unclear'),
  helpfulness: z.number().transform(clamp01).catch(0.5), evidence: str, learned_facts: strArr,
});

export async function model2Evaluate({ contextual_state, user_reaction, feedback_text }) {
  const { frame, ...reaction } = user_reaction;
  const prompt =
    `${frame ? 'The image shows what the user saw right after the assistant gave feedback.\n' : ''}` +
    `Contextual state: ${JSON.stringify(contextual_state)}\n` +
    `Feedback the assistant gave (part of the reaction context): ${JSON.stringify(feedback_text || '')}\n` +
    `User reaction signals: ${JSON.stringify(reaction)}\n\n` +
    'Evaluate the outcome of this interaction: did the user follow, acknowledge, ignore, or reject the feedback? Rate helpfulness 0..1, cite the evidence, ' +
    'and list durable facts learned about the object or the user\'s preferences regarding it (e.g. "user keeps keys in the blue bowl", "user does not want reminders about this").';
  return renameOut(await ask(MODEL_2_SYSTEM, prompt, outcomeSchema, outcomeZ, frame ? [frame] : []), 'outcome');
}

// ---------- 14. [model_2 modify]~: contextual_state + user_reaction + outcome + object_cards* -> object_cards* ----------
const modifySchema = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['create', 'update', 'none'] },
    card_id: { type: 'string', description: 'card id to update, or empty string' },
    card: {
      type: 'object',
      properties: {
        label: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' },
        attributes: { type: 'array', items: { type: 'string' } },
        notes: { type: 'array', items: { type: 'string' } },
        user_preferences: { type: 'array', items: { type: 'string' } },
      },
      required: ['label', 'name', 'description', 'attributes', 'notes', 'user_preferences'],
    },
    interaction_summary: { type: 'string' },
  },
  required: ['action', 'card_id', 'card', 'interaction_summary'],
};
const modifyZ = z.object({
  action: z.enum(['create', 'update', 'none']),
  card_id: z.string().nullable().transform((v) => v || null).catch(null),
  card: z.object({ label: str, name: str, description: str, attributes: strArr, notes: strArr, user_preferences: strArr }),
  interaction_summary: str,
});

export async function model2ModifyCards({ contextual_state, user_reaction, outcome, object_cards, current_focus }) {
  const { frame, ...reaction } = user_reaction;
  const cards = object_cards.map(({ embedding, interactions, ...c }) => ({ ...c, interaction_count: interactions?.length || 0 }));
  const prompt =
    `Contextual state: ${JSON.stringify(contextual_state)}\n` +
    `User reaction: ${JSON.stringify(reaction)}\nOutcome: ${JSON.stringify(outcome)}\n` +
    `Existing object cards: ${JSON.stringify(cards)}\n\n` +
    'Update the object memory. If contextual_state.matched_card_id is set, use action "update" with that card_id and add new notes/preferences only (do not repeat existing ones). ' +
    'If there is no match but one existing card clearly describes the same physical object (or the object it is part of), use "update" with that card\'s id instead of creating a duplicate. ' +
    'Otherwise, if the object is new, use action "create" (card_id "") with a short lowercase label, a human-friendly name, an identifying description, attributes, notes (including learned facts) and user preferences. ' +
    'Notes and preferences are short (max 15 words each). Use "none" only if nothing about this object is worth remembering.';
  const r = await ask(MODEL_2_SYSTEM, prompt, modifySchema, modifyZ);
  const o = r.output;
  // Enforce consistency with tool_3's match.
  // tool_3's match wins; without a match the model may still merge into an existing card it names (validated).
  if (contextual_state.matched_card_id) { if (o.action === 'create') o.action = 'update'; o.card_id = contextual_state.matched_card_id; }
  else if (o.action === 'update' && !object_cards.some((c) => c.id === o.card_id)) { o.action = 'create'; o.card_id = null; }
  if (o.action === 'create' && !o.card.label) o.card.label = current_focus?.label || 'object';
  return {
    change: {
      action: o.action, card_id: o.card_id, card: o.card,
      interaction: { summary: o.interaction_summary, outcome: outcome.result, helpfulness: outcome.helpfulness },
    },
    meta: r.meta,
  };
}

function renameOut({ output, meta }, name) { return { [name]: output, meta }; }

/** Enforce brevity of feedback_text: keep whole sentences within maxWords. */
export function limitWords(text, maxWords) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.split(' ').length <= maxWords) return t;
  const sentences = t.match(/[^.!?]+[.!?]+/g) || [];
  let out = '';
  for (const sn of sentences) { const next = (out + sn).trim(); if (next.split(' ').length > maxWords) break; out = next + ' '; }
  return out.trim() || t.split(' ').slice(0, maxWords).join(' ') + '…';
}
