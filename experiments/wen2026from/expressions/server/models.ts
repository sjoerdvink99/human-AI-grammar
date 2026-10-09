// Model steps of process 1. One function and one prompt per [model op] in design.json.
// Each prompt is built only from the representations in the state that precedes the step.
import { callModel } from './llm.ts';
import { renderSoundscape } from './synth.ts';
import {
  CompanionSelectionSchema,
  QuestionSchema,
  SceneSpecSchema,
  SkyboxPromptSchema,
  SkyboxSvgSchema,
  SoundPromptSchema,
  SoundRecipeSchema,
  SOUND_LAYER_TYPES,
  COMPANIONS,
  type CompanionChoice,
  type QuestionKind,
  type SceneSpec,
  type Soundscape,
  type SoundPrompt,
} from '../shared/types.ts';

// ---------------------------------------------------------------- model_1 (conversational guide)
const MODEL_1_SYSTEM = `You are a gentle, trauma-informed guide who helps a person co-create a personal virtual-reality sanctuary: a calm 360-degree place with an ambient soundscape and an optional animal companion. You are not a therapist and never diagnose. You speak warmly, briefly and concretely, in plain language. Never repeat the person's words back verbatim at length.`;

const QUESTION_FOCUS: Record<QuestionKind, string> = {
  environment:
    'Ask what kind of place they would like to be in (for example a forest, a beach, a mountain lake, a starry sky, a cosy cabin view), including time of day or weather if natural. Offer two or three short example ideas that fit their need.',
  sound:
    'Ask what they would like to hear in that place (for example rain, waves, wind, birdsong, crackling fire, soft drones, silence-like stillness). Offer two or three examples that fit the place they described.',
  companion:
    'Ask whether they would like a calm animal companion with them, and which kind. The available companions are: a cat, a dog, a rabbit, a bird, a fox, a turtle, or no companion. Mention these options naturally.',
};

export interface QuestionInput {
  kind: QuestionKind;
  support_need: string;
  environment_preference?: string;
  sound_preference?: string;
}

/** [model_1 generate]~ → environment_question_1 | sound_question_1 | companion_question_1 */
export async function askQuestion(input: QuestionInput): Promise<string> {
  const context = [
    `What the person needs support with:\n"""${input.support_need}"""`,
    input.environment_preference && `The place they would like:\n"""${input.environment_preference}"""`,
    input.sound_preference && `What they would like to hear:\n"""${input.sound_preference}"""`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const out = await callModel({
    role: 'model_1',
    system: MODEL_1_SYSTEM,
    prompt: `${context}\n\nWrite your next message to the person. ${QUESTION_FOCUS[input.kind]} If this is your first message, open with one short sentence acknowledging what they shared. Keep it to at most three sentences ending in a single question.`,
    schema: QuestionSchema,
  });
  return out.question.trim();
}

export interface ComposeInput {
  support_need: string;
  environment_preference: string;
  sound_preference: string;
  companion_preference: string;
}

/** [model_1 compose]~ → scene_spec_1 */
export async function composeSceneSpec(input: ComposeInput): Promise<SceneSpec> {
  return callModel({
    role: 'model_1',
    system: MODEL_1_SYSTEM,
    prompt: `Compose the specification of this person's sanctuary from the conversation below.

Support need: """${input.support_need}"""
Preferred place: """${input.environment_preference}"""
Preferred sounds: """${input.sound_preference}"""
Companion preference: """${input.companion_preference}"""

Rules:
- title: a short evocative name for the place.
- support_summary: one neutral sentence about what they need.
- intention: how this place should help them feel (one or two sentences).
- environment.palette: 3-6 hex colours that fit the place and mood.
- sound.elements: concrete sound sources (e.g. "light rain on leaves").
- companion.preference: what they said about a companion ("none" if they declined); temperament: how the companion should behave.
- grounding_phrase: one short, kind sentence the person could hold on to.
- Keep everything calm and safe; avoid anything threatening, dark or chaotic even if asked.`,
    schema: SceneSpecSchema,
  });
}

// ---------------------------------------------------------------- model_2 (skybox prompt writer)
/** [model_2 expand]~ → skybox_prompt_1 */
export async function expandSkyboxPrompt(scene_spec: SceneSpec): Promise<string> {
  const out = await callModel({
    role: 'model_2',
    system:
      'You write prompts for a 360-degree equirectangular panorama (skybox) generator. You describe only what is visible all around a viewer standing in the scene: sky, horizon, distant and mid-ground landscape, lighting, colours. No people, no text, no animals (a companion is added separately).',
    prompt: `Scene specification (JSON):\n${JSON.stringify(scene_spec, null, 2)}\n\nWrite one detailed skybox prompt (80-180 words). Describe the sky (zenith to horizon), the horizon all the way around (front, sides, behind), the ground near the viewer, light direction and the colour palette (${scene_spec.environment.palette.join(', ')}). Calm, serene, softly lit.`,
    schema: SkyboxPromptSchema,
  });
  return out.skybox_prompt.trim();
}

// ---------------------------------------------------------------- model_3 (sound prompt writer)
/** [model_3 expand]~ → sound_prompt_1 */
export async function expandSoundPrompt(scene_spec: SceneSpec, skybox_prompt: string): Promise<SoundPrompt> {
  return callModel({
    role: 'model_3',
    system:
      'You write structured prompts for an ambient soundscape generator. Soundscapes are seamless, loopable, calm backgrounds without speech or music with lyrics.',
    prompt: `Scene specification (JSON):\n${JSON.stringify(scene_spec, null, 2)}\n\nSkybox prompt (what the place looks like):\n"""${skybox_prompt}"""\n\nWrite the soundscape prompt record: description (one or two sentences), mood, tempo, duration_seconds (20-40 is typical) and 1-5 layers, each a concrete sound source with a prominence from 0 (barely there) to 1 (foreground). Match the scene's sound elements and intensity "${scene_spec.sound.intensity}".`,
    schema: SoundPromptSchema,
  });
}

// ---------------------------------------------------------------- model_4 (companion classifier)
/** [model_4 select] → companion_choice_1 (not generative: picks from a fixed set) */
export async function selectCompanion(
  scene_spec: SceneSpec,
  skybox_prompt: string,
  sound_prompt: SoundPrompt,
): Promise<CompanionChoice> {
  const out = await callModel({
    role: 'model_4',
    model: 'haiku',
    system: `You are a classifier. Choose exactly one companion from this fixed set: ${COMPANIONS.join(', ')}. Output only the choice.`,
    prompt: `Scene specification (JSON):\n${JSON.stringify(scene_spec)}\n\nSkybox prompt: """${skybox_prompt}"""\nSound prompt: ${JSON.stringify(sound_prompt)}\n\nWhich companion best matches the person's stated companion preference ("${scene_spec.companion.preference}")? If they declined or said none, choose "none". If they named an animal not in the set, choose the closest calm animal in the set.`,
    schema: CompanionSelectionSchema,
  });
  // Enforce the categorical constraint in code, not only in the prompt.
  return (COMPANIONS as readonly string[]).includes(out.companion_choice) ? out.companion_choice : 'none';
}

// ---------------------------------------------------------------- model_5 (panorama generator)
const SVG_W = 2048;
const SVG_H = 1024;

/** Remove anything active or external from model-written SVG. */
export function sanitizeSvg(svg: string): string {
  let s = svg.trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('model output contains no <svg> element');
  s = s.slice(start, end + 6);
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<text[\s\S]*?<\/text>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  // Force the equirectangular canvas size.
  s = s.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    const ns = /xmlns=/.test(cleaned) ? '' : ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${ns}${cleaned} width="${SVG_W}" height="${SVG_H}" viewBox="0 0 ${SVG_W} ${SVG_H}" preserveAspectRatio="none">`;
  });
  return s;
}

/** [model_5 generate]~ → skybox_hdr_1 (equirectangular panorama, as SVG) */
export async function generateSkybox(skybox_prompt: string): Promise<string> {
  const out = await callModel({
    role: 'model_5',
    timeoutMs: 300_000,
    textField: 'svg',
    system: `You are a panorama painter that outputs SVG. You paint 360x180-degree equirectangular panoramas on a ${SVG_W}x${SVG_H} canvas.
Projection rules:
- x maps to longitude: x=0 and x=${SVG_W} are the SAME direction (behind the viewer); x=${SVG_W / 2} is straight ahead. Content must wrap seamlessly: anything crossing the right edge must continue at the left edge.
- y maps to latitude: y=0 is straight up (zenith), y=${SVG_H / 2} is the horizon at eye level, y=${SVG_H} is straight down (nadir). Shapes near the top and bottom are stretched horizontally in the final view, so keep the zenith and nadir as smooth gradients.
- The horizon line should sit around y=${SVG_H / 2}; distant mountains, trees, water and shorelines sit just above or below it.
Style: painterly and soft. Use linear/radial gradients, layered silhouettes (paths), soft blur filters, and many small elements (stars, clouds, foliage) for richness. No text, no people, no animals, no <image>, no external references, no scripts. Cover the full canvas with no transparent areas.`,
    prompt: `Paint this panorama:\n"""${skybox_prompt}"""\n\nReply with only the SVG markup: a single <svg> element of roughly 5-15 KB, no explanation and no code fences.`,
    schema: SkyboxSvgSchema,
  });
  return sanitizeSvg(out.svg);
}

// ---------------------------------------------------------------- model_6 (soundscape generator)
/**
 * [model_6 generate]~ → soundscape_1 (audio).
 * Provider adapter: without an audio model, the language model composes a synthesis score from
 * the renderer's vocabulary and server/synth.ts renders it to WAV. A real text-to-audio model
 * would replace the body of this function and return audio directly.
 */
export async function generateSoundscape(sound_prompt: SoundPrompt): Promise<Soundscape> {
  const recipe = await callModel({
    role: 'model_6',
    system: `You are an ambient sound designer controlling a procedural synthesizer. Available layer types: ${SOUND_LAYER_TYPES.join(', ')}.
- wind: filtered noise with slow gusts. rain: hiss plus droplets. waves: noise swelling like surf. stream: bubbling brook. fire: crackles over warm rumble. birds: occasional chirps. crickets: pulsing high chirps. chimes: soft bell tones at pitch_hz. drone: warm sustained chord rooted at pitch_hz. rumble: deep low noise.
- gain 0-1 (loudness), brightness 0-1 (filter openness), rate 0-1 (speed of movement or density of events), pitch_hz (used by chimes, drone, birds, crickets), pan -1 (left) to 1 (right).
Keep the mix calm: total gain of all layers around 1.5-2.5, nothing harsh.`,
    prompt: `Soundscape prompt (JSON):\n${JSON.stringify(sound_prompt, null, 2)}\n\nCompose the synthesizer layers that best realise it (1-6 layers).`,
    schema: SoundRecipeSchema,
  });
  const wav = renderSoundscape(recipe, sound_prompt.duration_seconds);
  return { wav_base64: wav.toString('base64'), recipe };
}
