// Process 3 / 4 — illustrations. model_1 generate (visual_metaphor), model_1 expand (image_prompts).
import { callLLMJson } from './llm.ts';
import type { ImageSettings, Script } from '../shared/types.ts';

const SYSTEM = 'You are an art director for financial news videos.';

/** [model_1 generate]~: script + image_settings -> visual_metaphor */
export async function generateMetaphor(script: Script, settings: ImageSettings): Promise<string> {
  const prompt = `Propose ONE visual metaphor that can be shared by every illustration of this financial story,
so the images feel coherent (e.g. "the company as a ship navigating weather", "a growing city skyline of bars").
Respect the journalist's style settings: style=${settings.style}, palette=${settings.palette}, mood=${settings.mood}. ${settings.extra}

STORY: ${script.title} (${script.company})
${script.clips.map((c) => `- ${c.heading}: ${c.caption}`).join('\n')}

Return JSON: {"metaphor": "<one or two sentences>"}`;
  return callLLMJson(
    prompt,
    (v: any) => {
      if (typeof v?.metaphor !== 'string' || !v.metaphor.trim()) throw new Error('metaphor missing');
      return v.metaphor.trim();
    },
    { system: SYSTEM },
  );
}

/** [model_1 expand]~: visual_metaphor + script + image_settings -> image_prompts (one per caption, Five Ws) */
export async function expandPrompts(script: Script, settings: ImageSettings, metaphor: string): Promise<Record<string, string>> {
  const prompt = `Expand each caption into a text-to-image prompt using the Five Ws (Who, What, When, Where, Why).
Every prompt must express the shared visual metaphor and the style settings, describe a concrete scene, and contain no text/letters/logos in the image.
Shared visual metaphor: ${metaphor}
Style: ${settings.style}; palette: ${settings.palette}; mood: ${settings.mood}; aspect ${settings.aspect}. ${settings.extra}

CAPTIONS:
${script.clips.map((c) => `${c.id}: ${c.caption} (narration: ${c.narration})`).join('\n')}

Return JSON: {"<clip id>": "<prompt, max 70 words>", ...} for every clip id.`;
  return callLLMJson(
    prompt,
    (v: any) => {
      if (!v || typeof v !== 'object') throw new Error('expected object');
      const out: Record<string, string> = {};
      for (const c of script.clips) {
        if (typeof v[c.id] !== 'string' || !v[c.id].trim()) throw new Error(`prompt missing for ${c.id}`);
        out[c.id] = v[c.id].trim();
      }
      return out;
    },
    { system: SYSTEM },
  );
}
