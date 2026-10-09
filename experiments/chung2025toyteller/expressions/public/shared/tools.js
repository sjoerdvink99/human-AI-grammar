// Deterministic [tool ...] steps of the design. Pure functions, used by the server.
import { ACTION_LIBRARY, AXIS_NAMES, cosine, embeddingToObject } from './actions.js';
import { blendTracks, describeScene, retime, validateScene, validateTrack } from './motion.js';

export const CHARACTER_IDS = ['A', 'B'];
export const other = (id) => (id === 'A' ? 'B' : 'A');

// ---- setting (instruction record) ----
export function validateSetting(s) {
  if (!s || typeof s !== 'object') throw new Error('setting must be an object');
  const str = (v, max = 600) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const chars = Array.isArray(s.characters) ? s.characters : [];
  const palette = ['#d9603b', '#3b7dd9'];
  const characters = CHARACTER_IDS.map((id, i) => {
    const c = chars.find((x) => x?.id === id) || chars[i] || {};
    return {
      id,
      name: str(c.name, 60) || `Character ${id}`,
      description: str(c.description),
      personality: str(c.personality, 300),
      color: /^#[0-9a-fA-F]{6}$/.test(c.color || '') ? c.color : palette[i],
    };
  });
  return { title: str(s.title, 120), location: str(s.location, 300), era: str(s.era, 120), mood: str(s.mood, 120), premise: str(s.premise, 1200), characters };
}

export function describeSetting(s) {
  return [
    `Title: ${s.title || '(untitled)'}`,
    `Location: ${s.location || '(unspecified)'}`,
    `Era: ${s.era || '(unspecified)'}`,
    `Mood: ${s.mood || '(unspecified)'}`,
    `Premise: ${s.premise || '(none)'}`,
    ...s.characters.map((c) => `Character ${c.id}: ${c.name} — ${c.description || 'no description'}; personality: ${c.personality || 'unspecified'}`),
  ].join('\n');
}

// ---- process 6: [tool match] sentence_embedding -> nearest_actions* ----
export function matchActions(embedding, k = 3) {
  return ACTION_LIBRARY.map((a) => ({ name: a.name, gloss: a.gloss, vector: a.vector, similarity: Math.round(cosine(embedding, a.vector) * 1000) / 1000 }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
}

// ---- process 6: [tool compose] nearest_actions* -> action_embedding ----
export function composeEmbedding(nearest) {
  const ws = nearest.map((n) => Math.max(0, n.similarity) ** 4);
  const total = ws.reduce((a, b) => a + b, 0) || 1;
  return AXIS_NAMES.map((_, i) => Math.round((nearest.reduce((acc, n, j) => acc + n.vector[i] * ws[j], 0) / total) * 100) / 100);
}

// ---- processes 4, 10: [tool translate] action_embedding + active_character -> soft_prompt ----
// soft prompt = softmax-weighted action-library terms followed by a one-hot of the active character.
export function toSoftPrompt(embedding, activeCharacter, temperature = 0.05) {
  const sims = ACTION_LIBRARY.map((a) => cosine(embedding, a.vector));
  const ex = sims.map((s) => Math.exp(s / temperature));
  const z = ex.reduce((a, b) => a + b, 0);
  const actionWeights = ex.map((e) => Math.round((e / z) * 1000) / 1000);
  const characterWeights = CHARACTER_IDS.map((id) => (id === activeCharacter ? 1 : 0));
  return { terms: ACTION_LIBRARY.map((a) => a.name), actionWeights, characterWeights, vector: [...actionWeights, ...characterWeights] };
}

// ---- processes 4, 10: [tool compose] -> narration_prompt (multimodal: motion data + numbers + text) ----
export function composeNarrationPrompt({ setting, sceneMotion, activeCharacter, softPrompt }) {
  const top = softPrompt.terms.map((t, i) => [t, softPrompt.actionWeights[i]]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const named = (id) => setting?.characters.find((c) => c.id === id)?.name || `Character ${id}`;
  return [
    setting ? `STORY SETTING\n${describeSetting(setting)}` : '',
    `ACTIVE CHARACTER (initiates the action): ${activeCharacter} (${named(activeCharacter)}); reacting character: ${other(activeCharacter)} (${named(other(activeCharacter))})`,
    `ACTION SOFT PROMPT (weights over action vocabulary): ${top.map(([t, w]) => `${t}:${w}`).join(', ')}`,
    `SCENE MOTION (2D side view keyframes)\n${describeScene(sceneMotion)}`,
  ].filter(Boolean).join('\n\n');
}

// ---- process 5: [tool compose] setting + direction -> sentence_prompt ----
export function composeSentencePrompt({ setting, direction }) {
  return `STORY SETTING\n${describeSetting(setting)}\n\nDIRECTION FROM THE AUTHOR\n${direction?.trim() || '(none — continue the story naturally)'}`;
}

// ---- processes 3, 6, 7: [tool compose] proactive + reactive (+ user motion) -> scene ----
// fidelity: how much of the user's own performance is kept in the active character's track (0..1).
export function composeScene({ activeCharacter, proactive, reactive, userMotion = null, fidelity = 0.5 }) {
  let act = validateTrack(proactive);
  if (userMotion) act = blendTracks(act, validateTrack(userMotion), fidelity);
  let rea = validateTrack(reactive);
  const duration = Math.max(act.duration, rea.duration);
  if (act.duration !== duration) act = retime(act, duration);
  if (rea.duration !== duration) rea = retime(rea, duration);
  // keep the two bodies from starting inside each other
  const gap = rea.keyframes[0].x - act.keyframes[0].x;
  if (Math.abs(gap) < 0.5) {
    const shift = (gap >= 0 ? 1 : -1) * (0.9 - Math.abs(gap));
    rea = { ...rea, keyframes: rea.keyframes.map((k) => ({ ...k, x: Math.max(-3, Math.min(3, k.x + shift)) })) };
  }
  return validateScene({ duration, tracks: { [activeCharacter]: act, [other(activeCharacter)]: rea } });
}

export { embeddingToObject };
