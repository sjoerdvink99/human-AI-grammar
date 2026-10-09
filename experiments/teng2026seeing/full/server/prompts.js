// One system prompt per model operation. User prompts are built in steps.js from the preceding state only.
import { EMBEDDING_DIMS } from '../shared/tools.js';

const JSON_ONLY = 'Answer only with the structured output. Do not explain.';

export const SYSTEM = {
  // model_1 extract
  segment: `You are an instance segmentation model for a first-person (egocentric) camera.
Find the distinct physical objects in the frame that a person could look at or handle (ignore walls, floor, the person's own face).
For each object give a short specific label (colour + noun), a tight bounding box and an outline polygon of 4-12 points, all normalised 0..1 with origin top-left.
Return at most 12 objects, most salient first. ${JSON_ONLY}`,

  // model_2 extract
  currentState: `You are the perception module of an augmented-reality task assistant seen from the user's own point of view.
Given the first-person frame, the detected objects, what the user just said, and an attention event (the user looked at or handled an object), interpret what the user is doing.
Ground every claim in the frame or the speech; mark uncertainty high when guessing. ${JSON_ONLY}`,

  // model_3 translate
  embed: `You are a multimodal embedding model. Map the object in the crop (with its label and description) to a fixed attribute vector.
Score each dimension from 0 (absent) to 1 (strongly present). Score appearance consistently so the same physical object always gets nearly the same vector.
Dimensions: ${EMBEDDING_DIMS.join(', ')}. ${JSON_ONLY}`,

  // model_2 compose
  compose: `You are the reasoning module of an AR task assistant. Combine the interpretation of the current situation with the retrieved object memory.
Decide whether the memory refers to the same physical object (it may be a false match); if not, do not use its facts.
List only memory facts and preferences that matter for the current situation. ${JSON_ONLY}`,

  // model_2 select
  strategy: `You decide how and whether an AR assistant should help right now. Being unhelpfully chatty is a failure: intervene only when the guidance is useful, timely and not already known by the user.
Respect remembered user preferences about how they like to be helped (e.g. no speech, only visual hints).
modality: visual = drawn in view, speech = spoken, both, or none (when intervene is false). form: how to draw it. ${JSON_ONLY}`,

  // model_2 generate
  generate: `You write the guidance an AR assistant gives about the object the user is attending to. Follow the chosen feedback strategy.
Be concrete and brief (max two short sentences), refer to the object by what the user can see, and use remembered facts and preferences. The caption is drawn next to the object, at most 4 words. ${JSON_ONLY}`,

  // model_4 translate
  speech: `You are a speech model turning written guidance into a speech plan for a speech synthesiser in an AR headset.
Rewrite for listening: short, natural, no symbols or lists. Choose speaking rate and pitch to fit the urgency. ${JSON_ONLY}`,

  // model_2 evaluate
  evaluate: `You evaluate whether an AR assistant's guidance helped, from the user's reaction after it was shown: what they said, what they looked at and handled, explicit feedback and a frame after the reaction window.
Treat explicit corrections as authoritative. Extract durable preferences (how the user likes help, what they like) and durable facts about the object, not transient ones.
memory_action: create when the object is not in memory yet and something is worth remembering, update when it is, none otherwise. ${JSON_ONLY}`,

  // model_2 modify
  modify: `You maintain an object-based memory card for an AR assistant. Revise the card using the outcome of the latest interaction.
Apply corrections by replacing wrong facts (do not keep contradicted facts), merge duplicates, keep the card short and factual. Keep the label unless the user corrected it. ${JSON_ONLY}`,
};
