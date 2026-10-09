// tool_1 compose — deterministic text composition from prompt + environment (+ vr_scene context).
import type { Environment, SceneDoc } from "./types.ts";

const ENV_PHRASE: Record<Environment, string> = {
  forest: "a forest",
  beach: "a sunny beach",
  desert: "a desert",
  city: "a city street",
  snow: "a snowy landscape",
  space: "outer space",
  room: "an indoor room",
};

/** Strip the speech-style framing ("can you add a ...", "put a ... here") so only the object is left. */
export function objectPhrase(prompt: string): string {
  let p = prompt.trim().replace(/[.!?]+$/g, "");
  p = p.replace(
    /^(please\s+)?(can|could|would)\s+you\s+(please\s+)?|^(please\s+)?(i\s+want|i'd\s+like|i\s+would\s+like|give\s+me|make\s+me|create|generate|make|add|put|place|insert|spawn|show\s+me|get\s+me)\s+(me\s+)?/i,
    "",
  );
  p = p.replace(/^(add|put|place|insert|create|generate|make|spawn)\s+/i, "");
  p = p.replace(/\s+(here|there|in the scene|to the scene|into the scene|please)$/i, "");
  return p.trim() || prompt.trim();
}

/** augmented_prompt: the image prompt for model_1 built from prompt + environment. */
export function composeAugmentedPrompt(prompt: string, environment: Environment, scene?: SceneDoc): string {
  const obj = objectPhrase(prompt).replace(/^(a|an|the|one|some)\s+/i, "");
  const existing = scene?.objects.length
    ? ` Match the style of objects already in the scene: ${[...new Set(scene.objects.map((o) => o.name))].slice(0, 6).join(", ")}.`
    : "";
  return (
    `A single ${obj}, meant to be placed in ${ENV_PHRASE[environment]}. ` +
    `Show exactly one object, whole and centred, in a three-quarter view, with simple flat colours, ` +
    `on a plain uniform white background with no ground, shadow, frame or text.` +
    existing
  );
}

const STOP = new Set(["a", "an", "the", "of", "with", "and", "some", "one", "for", "in", "on", "to", "me", "my", "please", "that", "is", "it", "big", "small", "little", "large"]);

/** search_query: keywords for the 3D model library. The environment is not added: it would narrow results too much. */
export function composeSearchQuery(prompt: string, _environment: Environment): string {
  const words = objectPhrase(prompt)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
  return words.join(" ");
}
