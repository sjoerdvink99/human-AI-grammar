// Output schemas for every model step, named after the design's identifiers.
import { z } from 'zod';
import { EMBEDDING_DIMS } from '../shared/tools.js';

const unit = z.number().min(0).max(1);
const Box = z.array(unit).length(4).describe('[x, y, width, height], normalised 0..1 from the top-left');

// model_1 extract -> object_detections*
export const ObjectDetections = z.object({
  objects: z.array(z.object({
    label: z.string().min(1).describe('short noun phrase, e.g. "blue mug"'),
    bbox: Box,
    polygon: z.array(z.array(unit).length(2)).min(3).max(12).describe('instance outline, normalised [x,y] points'),
    confidence: unit,
  })).max(12),
});

// model_2 extract -> current_state
export const CurrentState = z.object({
  activity: z.string().describe('what the user is doing right now'),
  task_goal: z.string().describe('the larger task the user seems to be working on'),
  focus_object: z.string().describe('label of the object in focus'),
  focus_object_description: z.string().describe('visual description of the focus object'),
  user_intent: z.string().describe('what the user wants regarding the focus object'),
  observations: z.array(z.string()).max(5),
  uncertainty: z.enum(['low', 'medium', 'high']),
});

// model_3 translate -> object_embedding
export const ObjectEmbedding = z.object(
  Object.fromEntries(EMBEDDING_DIMS.map((d) => [d, unit])),
);
export const embeddingToVector = (e) => EMBEDDING_DIMS.map((d) => e[d]);

// model_2 compose -> contextual_state
export const ContextualState = z.object({
  situation: z.string().describe('the current situation in one or two sentences'),
  focus_object: z.string(),
  is_known_object: z.boolean().describe('true only if the memory match is the same physical object'),
  relevant_memory: z.array(z.string()).max(6).describe('remembered facts that bear on the situation'),
  user_preferences: z.array(z.string()).max(6),
  likely_need: z.string().describe('what help, if any, the user probably needs now'),
});

// model_2 select -> feedback_strategy
export const FeedbackStrategy = z.object({
  intervene: z.boolean(),
  modality: z.enum(['visual', 'speech', 'both', 'none']),
  form: z.enum(['highlight', 'label', 'arrow', 'checklist', 'warning', 'none']),
  urgency: z.enum(['low', 'medium', 'high']),
  rationale: z.string(),
}).refine((s) => s.intervene === (s.modality !== 'none'), { message: 'modality must be none exactly when intervene is false' });

// model_2 generate -> feedback_text
export const FeedbackText = z.object({
  text: z.string().min(1).max(240).describe('the guidance, one or two short sentences'),
  caption: z.string().max(32).describe('at most 4 words to draw next to the object'),
  checklist: z.array(z.string().max(40)).max(4).describe('only when form is checklist, else empty'),
});

// model_4 translate -> speech_feedback (a speech plan rendered by the browser synthesiser)
export const SpeechPlan = z.object({
  utterance: z.string().min(1).max(240).describe('the words to speak, written for the ear'),
  rate: z.number().min(0.7).max(1.4),
  pitch: z.number().min(0.7).max(1.3),
  emphasis: z.array(z.string()).max(3).describe('words to stress'),
});

// model_2 evaluate -> outcome
export const Outcome = z.object({
  helped: z.boolean(),
  verdict: z.enum(['followed', 'ignored', 'corrected', 'rejected', 'unclear']),
  correction: z.string().describe('what the user corrected about the assistant or the object, or empty'),
  learned_preferences: z.array(z.string()).max(4),
  learned_facts: z.array(z.string()).max(4),
  memory_action: z.enum(['create', 'update', 'none']),
  rationale: z.string(),
});

// model_2 modify -> object_cards* (the revised card)
export const CardUpdate = z.object({
  label: z.string().min(1),
  description: z.string(),
  facts: z.array(z.string()).max(10),
  user_preferences: z.array(z.string()).max(8),
  corrections: z.array(z.string()).max(8),
  history_note: z.string().describe('one line summarising this interaction'),
});
