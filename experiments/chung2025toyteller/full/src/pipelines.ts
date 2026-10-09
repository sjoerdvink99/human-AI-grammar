// Process orchestration: each function implements one process of design.json, step by step.
import { ActionVector, NearestAction, blendActions, matchActions } from '../shared/actions.ts';
import { composeMotion, composeNarrationPrompt, composeSentencePrompt, toSoftPrompt } from '../shared/tools.ts';
import { CharId, Point, SceneMotion, Setting, Story, Track, UserMotion, other } from '../shared/types.ts';
import { api } from './api.ts';

/** Reports the transformation currently running, in design notation, e.g. "[model_1 extract]". */
export type OnStep = (step: string) => void;

export const DEFAULT_FRAMES = 40;

/**
 * Shared tail of processes 3, 6 and 7:
 * [model_3 generate] -> [model_4 generate] -> [tool compose].
 * User-controlled tracks are preserved by compose; a model is only called for a character the user did not move.
 */
async function completeMotion(
  action: ActionVector,
  active: CharId,
  user: UserMotion,
  start: Record<CharId, Point>,
  frames: number,
  onStep: OnStep,
): Promise<{ proactive: Track; reactive: Track; motion: SceneMotion }> {
  const reactor = other(active);
  let proactive = user[active];
  if (!proactive) {
    onStep('[model_3 generate] proactive motion');
    proactive = await api.proactive({ action, active, start, frames, user });
  }
  let reactive = user[reactor];
  if (!reactive) {
    onStep('[model_4 generate] reactive motion');
    reactive = await api.reactive({ action, active, start, frames, activeTrack: proactive, user });
  }
  onStep('[tool compose] merge motions');
  return { proactive, reactive, motion: composeMotion(user, active, proactive, reactive) };
}

const startOf = (user: UserMotion, fallback: Record<CharId, Point>): Record<CharId, Point> => ({
  A: user.A?.[0] ?? fallback.A,
  B: user.B?.[0] ?? fallback.B,
});

/** Process 3 — Direct manipulation with AI motion completion: user_motion_1 → scene_motion_1. */
export async function directManipulation(user: UserMotion, current: Record<CharId, Point>, onStep: OnStep) {
  const frames = Math.max(user.A?.length ?? 0, user.B?.length ?? 0);
  onStep('[model_1 extract] recognize action');
  const action = await api.extractAction(user);
  onStep('[model_2 assign] active character');
  const active = await api.assignActiveFromMotion(user, action);
  const { motion } = await completeMotion(action, active, user, startOf(user, current), frames, onStep);
  return { action, active, motion };
}

/**
 * Processes 4 and 10 — story text from motion:
 * [model_1 extract] -> [model_2 assign] -> [tool translate] -> [tool compose] -> [model_6 generate]~
 */
export async function narrateMotion(setting: Setting, story: Story, segIndex: number, motion: SceneMotion, onStep: OnStep) {
  onStep('[model_1 extract] recognize action');
  const action = await api.extractAction(motion);
  onStep('[model_2 assign] active character');
  const active = await api.assignActiveFromMotion(motion, action);
  onStep('[tool translate] soft prompt');
  const softPrompt = toSoftPrompt(action);
  onStep('[tool compose] narration prompt');
  const narrationPrompt = composeNarrationPrompt(setting, story, segIndex, active, softPrompt);
  onStep('[model_6 generate] sentence');
  const sentence = await api.narrate(narrationPrompt);
  return { action, active, softPrompt, sentence };
}

/** Process 5 — Generate story text first: setting_1 + direction_1 → story_sentence_1. */
export async function sentenceFirst(setting: Setting, story: Story, direction: string, onStep: OnStep) {
  onStep('[tool compose] sentence prompt');
  const sentencePrompt = composeSentencePrompt(setting, story, direction);
  onStep('[model_6 generate] sentence');
  return api.generateSentence(sentencePrompt);
}

export interface TextAnalysis {
  sentenceEmbedding: ActionVector;
  nearest: NearestAction[];
  action: ActionVector;
  active: CharId;
}

/** Process 6, first half: story_sentence_1 → action_embedding_2 + active_character_2. */
export async function analyzeSentence(setting: Setting, sentence: string, onStep: OnStep): Promise<TextAnalysis> {
  onStep('[model_5 translate] sentence embedding');
  const sentenceEmbedding = await api.embedSentence(sentence);
  onStep('[tool match] nearest actions');
  const nearest = matchActions(sentenceEmbedding, 3);
  onStep('[tool compose] action embedding');
  const action = blendActions(nearest);
  onStep('[model_6 assign] active character');
  const active = await api.assignActiveFromSentence(setting, sentence, action);
  return { sentenceEmbedding, nearest, action, active };
}

/** Process 6, second half: → generated_motion_1. */
export async function motionFromText(analysis: TextAnalysis, current: Record<CharId, Point>, onStep: OnStep) {
  const { motion } = await completeMotion(analysis.action, analysis.active, {}, current, DEFAULT_FRAMES, onStep);
  return motion;
}

/** Process 7 — Manually control text-guided motion: user_motion_2 → combined_motion_1. */
export async function textGuidedManual(analysis: TextAnalysis, user: UserMotion, current: Record<CharId, Point>, onStep: OnStep) {
  const frames = Math.max(user.A?.length ?? 0, user.B?.length ?? 0);
  const { motion } = await completeMotion(analysis.action, analysis.active, user, startOf(user, current), frames, onStep);
  return motion;
}
