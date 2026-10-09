// Model and tool steps of design.json, one function per transformation.
// Each prompt is built only from the representations in the state before the step.
import { randomUUID } from "node:crypto";
import { callModel } from "./provider.ts";
import { sanitizeSkyboxSvg } from "./svgSanitize.ts";
import { encodeWav, renderRecipe, sanitizeRecipe, LOOP_SECONDS } from "./soundSynth.ts";
import { COMPANIONS, COMPANION_IDS, getCompanion } from "../shared/companions.ts";
import type { ChatTurn, CompanionChoice, SceneSpec, SoundPrompt, Soundscape, SynthRecipe } from "../shared/types.ts";

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;

const MANAGER_SYSTEM =
  "You are the Companion Manager of a VR sanctuary app that helps people who need emotional support. " +
  "You are warm, brief and gentle. You coordinate the creation of a personalised calming VR space. " +
  "Never diagnose. Output only the requested JSON.";

const questionSchema = {
  type: "object",
  properties: { question: str },
  required: ["question"],
  additionalProperties: false,
};

function cleanQuestion(q: string): string {
  const t = String(q || "").trim();
  if (!t) throw new Error("model_1 returned an empty question");
  return t.slice(0, 600);
}

// P1.1 [model_1 generate]~  support_need -> environment_question
export async function askEnvironmentQuestion(support_need: string): Promise<string> {
  const r = await callModel<{ question: string }>({
    role: "model_1 Companion Manager (environment_question)",
    system: MANAGER_SYSTEM,
    prompt:
      `The user said what they need:\n"""${support_need}"""\n\n` +
      "Acknowledge their feeling in one short sentence, then ask which surroundings they would like their sanctuary to have " +
      "(for example a place, landscape, time of day, weather). Offer two or three evocative examples suited to their need. Max 60 words.",
    schema: questionSchema,
  });
  return cleanQuestion(r.question);
}

// P1.3 [model_1 generate]~  support_need + environment_preference -> sound_question
export async function askSoundQuestion(support_need: string, environment_preference: string): Promise<string> {
  const r = await callModel<{ question: string }>({
    role: "model_1 Companion Manager (sound_question)",
    system: MANAGER_SYSTEM,
    prompt:
      `User's need: """${support_need}"""\nDesired surroundings: """${environment_preference}"""\n\n` +
      "Briefly affirm their choice of surroundings, then ask which ambient sounds they would like to hear there. " +
      "Suggest two or three sounds that fit the surroundings. Max 55 words.",
    schema: questionSchema,
  });
  return cleanQuestion(r.question);
}

// P1.5 [model_1 generate]~  support_need + environment_preference + sound_preference -> companion_question
export async function askCompanionQuestion(support_need: string, environment_preference: string, sound_preference: string): Promise<string> {
  const r = await callModel<{ question: string }>({
    role: "model_1 Companion Manager (companion_question)",
    system: MANAGER_SYSTEM,
    prompt:
      `User's need: """${support_need}"""\nDesired surroundings: """${environment_preference}"""\nDesired sounds: """${sound_preference}"""\n\n` +
      "Briefly affirm, then ask what kind of companion they would like to keep them company in the sanctuary " +
      "(e.g. age, personality, the role they play such as a friend, a grandparent, a calm listener). Max 55 words.",
    schema: questionSchema,
  });
  return cleanQuestion(r.question);
}

const sceneSpecSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "emotional_need", "mood", "environment", "soundscape", "companion"],
  properties: {
    title: str,
    emotional_need: str,
    mood: str,
    environment: {
      type: "object", additionalProperties: false,
      required: ["setting", "time_of_day", "weather", "key_elements", "colour_palette"],
      properties: { setting: str, time_of_day: str, weather: str, key_elements: strArr, colour_palette: strArr },
    },
    soundscape: {
      type: "object", additionalProperties: false,
      required: ["description", "elements"],
      properties: { description: str, elements: strArr },
    },
    companion: {
      type: "object", additionalProperties: false,
      required: ["role", "personality", "appearance", "voice"],
      properties: { role: str, personality: str, appearance: str, voice: str },
    },
  },
};

// P1.7 [model_1 compose]~  support_need + three preferences -> scene_spec
export async function composeSceneSpec(i: {
  support_need: string; environment_preference: string; sound_preference: string; companion_preference: string;
}): Promise<SceneSpec> {
  const spec = await callModel<SceneSpec>({
    role: "model_1 Companion Manager (scene_spec)",
    system: MANAGER_SYSTEM,
    prompt:
      "Combine the user's answers into a structured scene specification for their VR sanctuary. " +
      "Stay faithful to what they said; fill gaps with choices that serve their emotional need. " +
      "colour_palette: 3-6 CSS hex colours. key_elements: 3-8 concrete visual elements.\n\n" +
      `support_need: """${i.support_need}"""\n` +
      `environment_preference: """${i.environment_preference}"""\n` +
      `sound_preference: """${i.sound_preference}"""\n` +
      `companion_preference: """${i.companion_preference}"""`,
    schema: sceneSpecSchema,
  });
  if (!spec.environment?.setting || !spec.companion) throw new Error("scene_spec is incomplete");
  return spec;
}

// P1.8 [model_2 expand]~  scene_spec -> skybox_prompt
export async function expandSkyboxPrompt(scene_spec: SceneSpec): Promise<string> {
  const r = await callModel<{ skybox_prompt: string }>({
    role: "model_2 Environment assistant (skybox_prompt)",
    system:
      "You write prompts for a text-to-image model that generates seamless 360-degree equirectangular panoramas (skyboxes). " +
      "Output only the requested JSON.",
    prompt:
      "Write one rich, concrete prompt (60-120 words) for a seamless 360° equirectangular panorama of this scene, seen from " +
      "standing eye height. Describe sky, horizon, ground, lighting, colours and key elements and where they sit around the viewer. " +
      "No people or text in the image.\n\nscene_spec:\n" + JSON.stringify(scene_spec, null, 2),
    schema: { type: "object", properties: { skybox_prompt: str }, required: ["skybox_prompt"], additionalProperties: false },
  });
  const p = String(r.skybox_prompt || "").trim();
  if (p.length < 20) throw new Error("skybox_prompt too short");
  return p;
}

const soundPromptSchema = {
  type: "object", additionalProperties: false,
  required: ["description", "mood", "overall_intensity", "layers"],
  properties: {
    description: str,
    mood: str,
    overall_intensity: { type: "number", minimum: 0, maximum: 1 },
    layers: {
      type: "array", minItems: 1, maxItems: 6,
      items: {
        type: "object", additionalProperties: false,
        required: ["source", "character", "prominence"],
        properties: { source: str, character: str, prominence: { type: "number", minimum: 0, maximum: 1 } },
      },
    },
  },
};

// P1.9 [model_3 expand]~  scene_spec + skybox_prompt -> sound_prompt
export async function expandSoundPrompt(scene_spec: SceneSpec, skybox_prompt: string): Promise<SoundPrompt> {
  const r = await callModel<SoundPrompt>({
    role: "model_3 Sound assistant (sound_prompt)",
    system: "You design structured prompts for an ambient sound generation model. Output only the requested JSON.",
    prompt:
      "Design the ambient soundscape for this VR sanctuary as a structured prompt: an overall description, mood, " +
      "overall intensity (0 calm - 1 lively) and 1-6 layers (source, sonic character, prominence 0-1). It must match the " +
      "user's wishes in scene_spec.soundscape and be coherent with the visual environment.\n\n" +
      "scene_spec:\n" + JSON.stringify(scene_spec, null, 2) + `\n\nskybox_prompt:\n${skybox_prompt}`,
    schema: soundPromptSchema,
  });
  if (!Array.isArray(r.layers) || r.layers.length === 0) throw new Error("sound_prompt has no layers");
  return r;
}

// P1.10 [model_4 select]  scene_spec + skybox_prompt + sound_prompt -> companion_choice (from predefined roster)
export async function selectCompanion(scene_spec: SceneSpec, skybox_prompt: string, sound_prompt: SoundPrompt): Promise<CompanionChoice> {
  const roster = COMPANIONS.map((c) => `- ${c.id}: ${c.name}. ${c.summary}`).join("\n");
  const r = await callModel<CompanionChoice>({
    role: "model_4 Companion assistant (companion_choice)",
    system: "You choose which predefined companion character best fits a user's wishes. Output only the requested JSON.",
    prompt:
      `Predefined characters:\n${roster}\n\nChoose exactly one id that best matches the companion the user wants ` +
      "(scene_spec.companion) and fits the scene. Give a one-sentence reason.\n\n" +
      "scene_spec:\n" + JSON.stringify(scene_spec, null, 2) +
      `\n\nskybox_prompt:\n${skybox_prompt}\n\nsound_prompt:\n${JSON.stringify(sound_prompt)}`,
    schema: {
      type: "object", additionalProperties: false, required: ["companion_id", "reason"],
      properties: { companion_id: { type: "string", enum: COMPANION_IDS }, reason: str },
    },
  });
  // Enforce the categorical constraint in code, not only in the prompt.
  if (!getCompanion(r.companion_id)) throw new Error(`companion_choice "${r.companion_id}" is not a predefined character`);
  return r;
}

// P1.11 [model_5 generate]~  skybox_prompt -> skybox_hdr
export async function generateSkybox(skybox_prompt: string): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await callModel<{ svg: string }>({
        role: "model_5 Text-to-image (skybox_hdr)",
        system:
          "You are a text-to-image generator that paints seamless 360° equirectangular panoramas as SVG. " +
          "Output only the requested JSON.",
        prompt:
          "Paint this panorama as one SVG with viewBox=\"0 0 2048 1024\" (equirectangular: x = longitude 0-360°, " +
          "y = latitude, horizon at y=512, top row is the zenith, bottom row is the nadir). The centre column (x=1024) is " +
          "straight ahead of the viewer, x=512 is to their left, x=1536 to their right, the edges are behind. Requirements:\n" +
          "- the left edge (x=0) and right edge (x=2048) must match so the panorama wraps seamlessly;\n" +
          "- fill the whole canvas: sky gradient at top, ground at bottom; use linearGradient/radialGradient, " +
          "layered paths for distant hills/mountains/trees/water, soft shapes for clouds, and lighting/glow;\n" +
          "- spread the key elements around the full 360°; no text, no people, no <image>, no scripts;\n" +
          "- aim for 60-200 elements, rich colour, painterly and calming. Keep it under 40 KB.\n\n" +
          `Prompt:\n${skybox_prompt}`,
        schema: { type: "object", properties: { svg: str }, required: ["svg"], additionalProperties: false },
        timeoutMs: 420_000,
      });
      return sanitizeSkyboxSvg(r.svg);
    } catch (e) {
      lastErr = e;
      console.warn("[model_5] invalid output, retrying:", (e as Error).message);
    }
  }
  throw lastErr;
}

const synthLayerSchema = {
  type: "object", additionalProperties: false,
  required: ["kind", "gain"],
  properties: {
    kind: { type: "string", enum: ["noise", "drone", "chirps", "drops", "chimes"] },
    gain: { type: "number", minimum: 0, maximum: 1 },
    colour: { type: "string", enum: ["white", "pink", "brown"] },
    lowpass_hz: { type: "number" },
    swell_rate_hz: { type: "number" },
    swell_depth: { type: "number" },
    freqs_hz: { type: "array", items: { type: "number" } },
    waveform: { type: "string", enum: ["sine", "triangle"] },
    vibrato_hz: { type: "number" },
    base_hz: { type: "number" },
    spread_hz: { type: "number" },
    per_minute: { type: "number" },
    chirp_ms: { type: "number" },
    notes_hz: { type: "array", items: { type: "number" } },
    decay_s: { type: "number" },
  },
};

const soundscapes = new Map<string, Buffer>();
export function getSoundscapeWav(id: string): Buffer | undefined {
  return soundscapes.get(id);
}

// P1.13 [model_6 generate]~  sound_prompt -> soundscape
export async function generateSoundscape(sound_prompt: SoundPrompt): Promise<Soundscape> {
  const raw = await callModel<SynthRecipe>({
    role: "model_6 Sound generation (soundscape)",
    system:
      "You are an ambient sound generation model. You realise sound prompts as procedural synthesis recipes that are " +
      "rendered to audio. Output only the requested JSON.",
    prompt:
      "Generate a looping ambient soundscape for this prompt by writing 1-8 synthesis layers. Layer kinds and fields:\n" +
      "- noise: colour white|pink|brown, lowpass_hz (80-10000), swell_rate_hz (0-2), swell_depth (0-1). Wind, rain, surf, streams, fire hiss.\n" +
      "  (Ocean surf: brown noise, lowpass ~600, swell_rate ~0.08, depth ~0.8. Rain: pink/white, lowpass ~5000, depth 0.1. Wind: pink, lowpass ~400-900, swell 0.05-0.2.)\n" +
      "- drone: freqs_hz (1-6 values, 30-2000), waveform sine|triangle, vibrato_hz. Warm pads, humming, singing bowls.\n" +
      "- chirps: base_hz, spread_hz, per_minute, chirp_ms. Birds, crickets (crickets: high base, short chirp_ms, many per minute).\n" +
      "- drops: base_hz, per_minute. Water drops, crackling fire (fire: low base, many per minute).\n" +
      "- chimes: notes_hz (pentatonic works well), per_minute, decay_s. Wind chimes, bells.\n" +
      "gain is 0-1 per layer; balance the layers by the prompt's prominence values and keep it calm.\n\n" +
      `sound_prompt:\n${JSON.stringify(sound_prompt, null, 2)}`,
    schema: {
      type: "object", additionalProperties: false, required: ["title", "layers"],
      properties: { title: str, layers: { type: "array", minItems: 1, maxItems: 8, items: synthLayerSchema } },
    },
  });
  const recipe = sanitizeRecipe(raw);
  if (recipe.layers.length === 0) throw new Error("soundscape recipe has no valid layers");
  const wav = encodeWav(renderRecipe(recipe, Math.floor(Math.random() * 1e6)));
  const id = randomUUID();
  soundscapes.set(id, wav);
  return { id, url: `/api/soundscape/${id}.wav`, recipe, duration_s: LOOP_SECONDS };
}

// P2.1 [tool_2 generate]  vr_sanctuary + utterance -> reply (language part of the conversational service)
export async function converse(i: {
  companion_id: string; scene_spec: SceneSpec; history: ChatTurn[]; utterance: string;
}): Promise<string> {
  const c = getCompanion(i.companion_id);
  if (!c) throw new Error("unknown companion");
  const transcript = i.history.slice(-16).map((t) => `${t.speaker === "user" ? "User" : c.name}: ${t.text}`).join("\n");
  const r = await callModel<{ reply: string }>({
    role: "tool_2 Conversational service (reply)",
    system:
      `${c.persona} You are an embodied companion standing with the user inside their personal VR sanctuary: ` +
      `${i.scene_spec.title} — ${i.scene_spec.environment.setting}, ${i.scene_spec.environment.time_of_day}, ` +
      `${i.scene_spec.environment.weather}. Sounds: ${i.scene_spec.soundscape.description}. ` +
      `The user came here because: ${i.scene_spec.emotional_need}. They wanted a companion who is: ` +
      `${i.scene_spec.companion.role}, ${i.scene_spec.companion.personality}. ` +
      "Your words will be spoken aloud: reply in 1-3 short, natural spoken sentences, no lists, no emoji, no stage directions. " +
      "Be supportive and present. If the user mentions self-harm or crisis, gently encourage contacting local emergency services or a crisis line. " +
      "Output only the requested JSON.",
    prompt: (transcript ? `Conversation so far:\n${transcript}\n\n` : "") + `User says: "${i.utterance}"`,
    schema: { type: "object", properties: { reply: str }, required: ["reply"], additionalProperties: false },
    timeoutMs: 90_000,
  });
  return String(r.reply || "").trim() || "I'm here with you.";
}
