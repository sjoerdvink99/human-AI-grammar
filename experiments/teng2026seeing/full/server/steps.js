// Model steps of process 1, one function per transformation, in design order.
// Each prompt is built only from the representations in the state that precedes the step.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { callModel } from './llm.js';
import { SYSTEM } from './prompts.js';
import * as S from './schemas.js';
import { matchMemory } from '../shared/tools.js';
import { getCards, cardForPrompt, upsertCard, getCard } from './memory.js';

const TMP = path.resolve('.tmp');

/** Write data-URL images into a fresh working directory the model may read. */
export function workspaceWith(images) {
  const dir = path.join(TMP, crypto.randomBytes(6).toString('hex'));
  fs.mkdirSync(dir, { recursive: true });
  const paths = {};
  for (const [name, dataUrl] of Object.entries(images)) {
    if (!dataUrl) continue;
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUrl);
    if (!m) throw new Error(`${name} is not a base64 image data URL`);
    const p = path.join(dir, `${name}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
    fs.writeFileSync(p, Buffer.from(m[2], 'base64'));
    paths[name] = p;
  }
  return { dir, paths, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const j = (x) => JSON.stringify(x, null, 1);

// 1. [model_1 extract]  video_stream -> object_detections*
export async function segmentObjects({ frame }) {
  const ws = workspaceWith({ frame });
  try {
    const out = await callModel({
      role: 'model_1', system: SYSTEM.segment, schema: S.ObjectDetections, workdir: ws.dir, images: [ws.paths.frame],
      prompt: 'Segment the objects in this first-person camera frame.',
    });
    return out.objects
      .filter((o) => o.bbox[2] > 0.01 && o.bbox[3] > 0.01)
      .map((o, i) => ({ id: `det_${i + 1}`, ...o, bbox: clampBox(o.bbox) }));
  } finally { ws.cleanup(); }
}
const clampBox = ([x, y, w, h]) => [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)];

// 4. [model_2 extract]~  video_stream + object_detections* + user_instruction + attention_event -> current_state
export async function extractCurrentState({ frame, crop, object_detections, user_instruction, attention_event }, ws) {
  const state = await callModel({
    role: 'model_2', system: SYSTEM.currentState, schema: S.CurrentState, workdir: ws.dir,
    images: [ws.paths.frame, ws.paths.crop].filter(Boolean),
    prompt: `The first image is the user's current first-person view${crop ? '; the second is a crop of the object they attend to' : ''}.
Detected objects: ${j(object_detections.map(({ id, label, bbox }) => ({ id, label, bbox })))}
Attention event: ${j(attention_event)}
What the user just said: ${user_instruction ? JSON.stringify(user_instruction) : '(nothing)'}
Interpret the user's current state.`,
  });
  // The focus crop travels with current_state so model_3 can embed the object in focus.
  return { ...state, focus_detection_id: attention_event.object_id, has_focus_crop: Boolean(crop) };
}

// 5. [model_3 translate]  current_state -> object_embedding
export async function embedObject({ current_state }, ws) {
  const e = await callModel({
    role: 'model_3', system: SYSTEM.embed, schema: S.ObjectEmbedding, workdir: ws.dir,
    images: current_state.has_focus_crop ? [ws.paths.crop] : [],
    prompt: `Object: ${current_state.focus_object}\nDescription: ${current_state.focus_object_description}\nEmbed this object.`,
  });
  return S.embeddingToVector(e);
}

// 6. [tool_3 match]  object_embedding + object_cards* -> memory_match
export function retrieveMemory({ object_embedding }) {
  return matchMemory(object_embedding, getCards());
}

// 7. [model_2 compose]~  current_state + memory_match -> contextual_state
export async function composeContext({ current_state, memory_match }, ws) {
  const { focus_detection_id, has_focus_crop, ...cs } = current_state;
  const out = await callModel({
    role: 'model_2', system: SYSTEM.compose, schema: S.ContextualState, workdir: ws.dir,
    prompt: `Current state: ${j(cs)}
Most similar remembered object (cosine similarity ${memory_match.similarity}, threshold ${memory_match.threshold}): ${memory_match.card ? j(cardForPrompt(memory_match.card)) : 'none above threshold — this looks like a new object'}
Compose the contextual state.`,
  });
  return {
    ...out,
    is_known_object: Boolean(memory_match.card_id) && out.is_known_object,
    memory_card_id: memory_match.card_id && out.is_known_object ? memory_match.card_id : null,
    focus_detection_id,
  };
}

// 8. [model_2 select]  contextual_state -> feedback_strategy
export async function selectStrategy({ contextual_state }, ws) {
  return callModel({
    role: 'model_2', system: SYSTEM.strategy, schema: S.FeedbackStrategy, workdir: ws.dir,
    prompt: `Contextual state: ${j(stripIds(contextual_state))}\nChoose the feedback strategy.`,
  });
}

// 9. [model_2 generate]~  contextual_state + feedback_strategy -> feedback_text
export async function generateFeedback({ contextual_state, feedback_strategy }, ws) {
  return callModel({
    role: 'model_2', system: SYSTEM.generate, schema: S.FeedbackText, workdir: ws.dir,
    prompt: `Contextual state: ${j(stripIds(contextual_state))}\nFeedback strategy: ${j(feedback_strategy)}\nWrite the guidance.`,
  });
}

// 10. [model_4 translate]  feedback_text (+ feedback_strategy) -> speech_feedback
export async function translateToSpeech({ feedback_text, feedback_strategy }, ws) {
  return callModel({
    role: 'model_4', system: SYSTEM.speech, schema: S.SpeechPlan, workdir: ws.dir,
    prompt: `Guidance: ${JSON.stringify(feedback_text.text)}\nUrgency: ${feedback_strategy.urgency}\nProduce the speech plan.`,
  });
}

// 13. [model_2 evaluate]~  contextual_state + speech_feedback + ar_feedback + user_reaction -> outcome
export async function evaluateOutcome({ contextual_state, speech_feedback, ar_feedback, user_reaction }, ws) {
  const { frame, ...reaction } = user_reaction;
  return callModel({
    role: 'model_2', system: SYSTEM.evaluate, schema: S.Outcome, workdir: ws.dir,
    images: ws.paths.reaction_frame ? [ws.paths.reaction_frame] : [],
    prompt: `Contextual state at the time of guidance: ${j(stripIds(contextual_state))}
Guidance drawn in view (AR): ${j(ar_feedback)}
Guidance spoken: ${speech_feedback ? JSON.stringify(speech_feedback.utterance) : '(none)'}
User reaction during the following ${Math.round(reaction.window_ms / 1000)} s: ${j(reaction)}
${ws.paths.reaction_frame ? 'The image is the first-person view at the end of the reaction window.' : ''}
Evaluate the outcome.`,
  });
}

// 14. [model_2 modify]~  contextual_state + user_reaction + outcome + object_cards* -> object_cards*
export async function updateMemory({ contextual_state, user_reaction, outcome, object_embedding, thumbnail }, ws) {
  if (outcome.memory_action === 'none') return { card: null, changed: false };
  const existing = contextual_state.memory_card_id ? getCard(contextual_state.memory_card_id) : null;
  const { frame, ...reaction } = user_reaction;
  const update = await callModel({
    role: 'model_2', system: SYSTEM.modify, schema: S.CardUpdate, workdir: ws.dir,
    prompt: `Current card: ${existing ? j(cardForPrompt(existing)) : '(none — create a new card for this object)'}
Situation: ${j(stripIds(contextual_state))}
User reaction: ${j(reaction)}
Outcome: ${j(outcome)}
Write the revised card.`,
  });
  const card = upsertCard(existing?.id, update, { embedding: object_embedding, thumbnail });
  return { card, changed: true, created: !existing };
}

const stripIds = ({ memory_card_id, focus_detection_id, ...rest }) => rest;
