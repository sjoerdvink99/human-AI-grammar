// Every transformation of the design, one function each. Names follow the design.
// The browser orchestrates processes by calling these one step at a time (POST /api/step/<name>).
import { callModel } from './model.js';
import { ROLES } from './roles.js';
import { validateEmbedding, embeddingToObject, AXIS_NAMES } from '../public/shared/actions.js';
import { describeScene, describeTrack, validateScene, validateTrack } from '../public/shared/motion.js';
import {
  composeEmbedding, composeNarrationPrompt, composeScene, composeSentencePrompt, describeSetting,
  matchActions, other, toSoftPrompt, validateSetting,
} from '../public/shared/tools.js';

const embText = (e) => AXIS_NAMES.map((n, i) => `${n}=${e[i]}`).join(', ');
const sentence = (j, key = 'sentence') => {
  const s = typeof j?.[key] === 'string' ? j[key].trim() : '';
  if (!s) throw new Error(`missing "${key}"`);
  if (s.length > 400) throw new Error('sentence too long');
  return s;
};
const charId = (v) => {
  if (v !== 'A' && v !== 'B') throw new Error('active must be "A" or "B"');
  return v;
};
// A motion argument is either a scene ({tracks}) or a single track.
const motionText = (m, label) => (m.tracks ? describeScene(validateScene(m)) : describeTrack(validateTrack(m), label));

export const STEPS = {
  // ---------- process 1: (setting_1) -> [model_6 expand]~ -> (setting_2)
  async expandSetting({ setting }) {
    const s = validateSetting(setting);
    const prompt = `Expand this story setting. Keep everything the author wrote, fill in empty fields, and enrich descriptions and personalities so they suggest how each character moves (posture, energy, typical gestures). Keep character ids A and B and their colours.\n\n${describeSetting(s)}\n\nSchema: {"title","location","era","mood","premise","characters":[{"id":"A","name","description","personality","color"},{"id":"B",...}]}`;
    const out = await callModel(ROLES.model_6, prompt, (j) => validateSetting({ ...j, characters: (j.characters || []).map((c, i) => ({ color: s.characters[i].color, ...c })) }));
    return { setting: out };
  },

  // ---------- process 2: (setting_1) -> [model_7 generate]~ -> (portraits_1)*
  async generatePortraits({ setting }) {
    const s = validateSetting(setting);
    const portraits = await Promise.all(s.characters.map(async (c) => {
      const prompt = `Draw a portrait of ${c.name}.\nDescription: ${c.description || 'none'}\nPersonality: ${c.personality || 'none'}\nMain colour: ${c.color}\nStory setting: ${s.location}; ${s.era}; mood ${s.mood}.`;
      const svg = await callModel(ROLES.model_7, prompt, (j) => sanitizeSvg(j.svg));
      return { character: c.id, svg };
    }));
    return { portraits };
  },

  // ---------- processes 3, 4, 10: [model_1 extract] motion -> action_embedding
  async extractActionEmbedding({ motion }) {
    const prompt = `Embed the action in this motion.\n\n${motionText(motion, 'performer')}`;
    return callModel(ROLES.model_1, prompt, (j) => ({ embedding: validateEmbedding(j.embedding), label: String(j.label || '').slice(0, 60) }));
  },

  // ---------- processes 3, 4, 10: [model_2 assign] -> active_character
  async assignActiveCharacter({ setting, motion, embedding }) {
    const prompt = [
      setting ? `SETTING\n${describeSetting(validateSetting(setting))}` : 'No character descriptions available.',
      `ACTION EMBEDDING: ${embText(validateEmbedding(embedding))}`,
      `MOTION\n${motionText(motion, 'performer (character not yet known)')}`,
      motion.tracks ? 'Which character track initiates this action?' : 'Which character would perform this action in the story?',
    ].join('\n\n');
    return callModel(ROLES.model_2, prompt, (j) => ({ active: charId(j.active), reason: String(j.reason || '').slice(0, 200) }));
  },

  // ---------- processes 3, 6, 7: [model_3 generate] -> proactive_motion
  async generateProactiveMotion({ setting, storySentence, userMotion, embedding, active }) {
    charId(active);
    const c = setting ? validateSetting(setting).characters.find((x) => x.id === active) : null;
    const prompt = [
      c ? `ACTIVE CHARACTER ${active}: ${c.name} — ${c.description}; personality: ${c.personality}` : `ACTIVE CHARACTER: ${active}`,
      storySentence ? `STORY SENTENCE TO ACT OUT: ${storySentence}` : '',
      `ACTION EMBEDDING: ${embText(validateEmbedding(embedding))}`,
      userMotion ? `USER PERFORMANCE\n${describeTrack(validateTrack(userMotion), 'user')}` : 'No user performance: create the motion yourself, starting around x=-0.8 facing right.',
    ].filter(Boolean).join('\n\n');
    return callModel(ROLES.model_3, prompt, (j) => ({ motion: validateTrack(j.motion) }));
  },

  // ---------- processes 3, 6, 7: [model_4 generate] -> reactive_motion
  async generateReactiveMotion({ setting, storySentence, userMotion, proactive, active }) {
    charId(active);
    const set = setting ? validateSetting(setting) : null;
    const c = set?.characters.find((x) => x.id === other(active));
    const prompt = [
      c ? `REACTING CHARACTER ${c.id}: ${c.name} — ${c.description}; personality: ${c.personality}` : `REACTING CHARACTER: ${other(active)}`,
      storySentence ? `STORY SENTENCE: ${storySentence}` : '',
      `PROACTIVE MOTION of character ${active}\n${describeTrack(validateTrack(proactive), active)}`,
      userMotion ? `ORIGINAL USER PERFORMANCE of ${active}\n${describeTrack(validateTrack(userMotion), 'user')}` : '',
      `Generate the reactive motion of character ${other(active)}.`,
    ].filter(Boolean).join('\n\n');
    return callModel(ROLES.model_4, prompt, (j) => ({ motion: validateTrack(j.motion) }));
  },

  // ---------- processes 3, 6, 7: [tool compose] -> scene_motion / generated_motion / combined_motion
  async composeScene({ active, proactive, reactive, userMotion, fidelity }) {
    return { scene: composeScene({ activeCharacter: charId(active), proactive, reactive, userMotion, fidelity }) };
  },

  // ---------- processes 4, 10: [tool translate] -> soft_prompt
  async toSoftPrompt({ embedding, active }) {
    return { softPrompt: toSoftPrompt(validateEmbedding(embedding), charId(active)) };
  },

  // ---------- processes 4, 10: [tool compose] -> narration_prompt
  async composeNarrationPrompt({ setting, scene, active, softPrompt }) {
    return { narrationPrompt: composeNarrationPrompt({ setting: setting ? validateSetting(setting) : null, sceneMotion: validateScene(scene), activeCharacter: charId(active), softPrompt }) };
  },

  // ---------- processes 4, 10: [model_6 generate]~ narration_prompt -> motion_sentence / regenerated_sentence
  async narrateScene({ narrationPrompt }) {
    const prompt = `${narrationPrompt}\n\nWrite ONE story sentence (max 35 words, past tense, using the character names if known) that narrates exactly what happens in this motion. Write it as story prose: never mention numbers, distances, coordinates, keyframes or angles. Schema: {"sentence": "..."}`;
    return callModel(ROLES.model_6, prompt, (j) => ({ sentence: sentence(j) }));
  },

  // ---------- process 5: [tool compose] setting + direction -> sentence_prompt
  async composeSentencePrompt({ setting, direction }) {
    return { sentencePrompt: composeSentencePrompt({ setting: validateSetting(setting), direction }) };
  },

  // ---------- process 5: [model_6 generate]~ sentence_prompt -> story_sentence
  async generateStorySentence({ sentencePrompt }) {
    const prompt = `${sentencePrompt}\n\nWrite ONE story sentence (max 35 words, past tense) in which one character does a clear physical action toward the other, following the direction. Schema: {"sentence": "..."}`;
    return callModel(ROLES.model_6, prompt, (j) => ({ sentence: sentence(j) }));
  },

  // ---------- process 6: [model_5 translate] story_sentence -> sentence_embedding
  async embedSentence({ storySentence }) {
    return callModel(ROLES.model_5, `SENTENCE: ${storySentence}`, (j) => ({ embedding: validateEmbedding(j.embedding) }));
  },

  // ---------- process 6: [tool match] -> nearest_actions*
  async matchActions({ embedding }) {
    return { nearest: matchActions(validateEmbedding(embedding), 3) };
  },

  // ---------- process 6: [tool compose] nearest_actions* -> action_embedding
  async composeEmbedding({ nearest }) {
    return { embedding: composeEmbedding(nearest) };
  },

  // ---------- process 6: [model_6 assign] setting + story_sentence + action_embedding -> active_character
  async assignCharacterFromSentence({ setting, storySentence, embedding }) {
    const prompt = `${describeSetting(validateSetting(setting))}\n\nSENTENCE: ${storySentence}\nACTION EMBEDDING: ${embText(validateEmbedding(embedding))}\n\nWhich character ("A" or "B") performs (initiates) the physical action in the sentence? Schema: {"active": "A"|"B", "reason": "short"}`;
    return callModel(ROLES.model_6, prompt, (j) => ({ active: charId(j.active), reason: String(j.reason || '').slice(0, 200) }));
  },
};

export function sanitizeSvg(svg) {
  if (typeof svg !== 'string') throw new Error('svg must be a string');
  let s = svg.trim();
  const start = s.indexOf('<svg'), end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('not an svg');
  s = s.slice(start, end + 6)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])(?!#)[^"']*/gi, '$1#');
  if (!/xmlns=/.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (s.length > 60000) throw new Error('svg too large');
  return s;
}

export { embeddingToObject };
