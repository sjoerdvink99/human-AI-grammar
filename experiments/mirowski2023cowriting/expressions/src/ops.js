// Every [model ...] operation of the design: one system prompt and one output validator per operation.
// The user prompt is always a prompt that the client composed with a tool step (public/shared/tools.js).
import { callModel } from './model.js';

const str = (v) => (typeof v === 'string' ? v.trim() : '');

export function parseJson(text) {
  const t = String(text).replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(t); } catch {}
  const starts = [t.indexOf('['), t.indexOf('{')].filter((i) => i >= 0);
  for (const start of starts.sort((a, b) => a - b)) {
    const close = t[start] === '[' ? ']' : '}';
    const end = t.lastIndexOf(close);
    if (end > start) {
      try { return JSON.parse(t.slice(start, end + 1)); } catch {}
    }
  }
  throw new Error('Model output was not valid JSON');
}

export function validateTitle(text) {
  const t = str(text).split('\n').map((l) => l.trim()).find(Boolean) || '';
  const clean = t.replace(/^title:\s*/i, '').replace(/^["'*#\s]+|["'*\s]+$/g, '');
  if (!clean || clean.length > 120) throw new Error('Title was empty or too long');
  return clean;
}

export function validateTitleCandidates(text) {
  const arr = parseJson(text);
  if (!Array.isArray(arr)) throw new Error('Expected a JSON array of titles');
  const titles = [...new Set(arr.map((t) => validateTitle(typeof t === 'string' ? t : t?.title)))];
  if (titles.length < 2) throw new Error('Expected at least two title candidates');
  return titles;
}

export function validateCharacters(text) {
  let arr = parseJson(text);
  if (arr && !Array.isArray(arr) && Array.isArray(arr.characters)) arr = arr.characters;
  if (!Array.isArray(arr)) throw new Error('Expected a JSON array of characters');
  const chars = arr
    .map((c) => ({ name: str(c?.name), description: str(c?.description) }))
    .filter((c) => c.name && c.description);
  if (!chars.length) throw new Error('No valid characters (each needs name and description)');
  const seen = new Set();
  return chars.filter((c) => !seen.has(c.name.toLowerCase()) && seen.add(c.name.toLowerCase()));
}

export function validateScenes(text) {
  let arr = parseJson(text);
  if (arr && !Array.isArray(arr) && Array.isArray(arr.scenes)) arr = arr.scenes;
  if (!Array.isArray(arr)) throw new Error('Expected a JSON array of scenes');
  const scenes = arr
    .map((s) => ({ place: str(s?.place), plot_element: str(s?.plot_element), beat: str(s?.beat) }))
    .filter((s) => s.place && s.beat);
  if (!scenes.length) throw new Error('No valid scenes (each needs place and beat)');
  return scenes.map((s) => ({ ...s, plot_element: s.plot_element || 'Rising action' }));
}

export function validateLocation(text, name) {
  const obj = parseJson(text);
  const description = str(obj?.description);
  if (!description) throw new Error('Location description was empty');
  return { name: name || str(obj?.name), description };
}

export function validateDialogue(text) {
  const t = str(text).replace(/^```\w*\n?|```$/g, '').trim();
  if (t.length < 20) throw new Error('Dialogue was empty');
  return t;
}

const FORMAT = {
  characters:
    'Respond with ONLY a JSON array, no prose, of objects {"name": string, "description": string}. The description is 1-3 sentences.',
  scenes:
    'Respond with ONLY a JSON array, no prose, of objects {"place": string, "plot_element": string, "beat": string}. "place" is a short reusable location name (reuse the exact same string when a scene returns to a place). "plot_element" is the dramatic function (e.g. "Exposition", "Inciting incident", "Rising action", "Crisis", "Climax", "Resolution"). "beat" is 1-3 sentences saying what happens, naming the characters involved.',
  dialogue:
    'Write in script format: each line starts with the CHARACTER NAME in capitals, a colon, then the line. Stage directions go in parentheses on their own lines. Do not add a scene heading, title, or commentary.',
};

export const OPS = {
  // P1 [model generate] title_prompt_1 -> title_1
  generate_title: {
    system: 'You are a creative writing assistant that writes titles. Reply with the title only, on one line, no quotes or commentary.',
    validate: validateTitle,
  },
  // P2 [model generate]~ title_prompt_1 -> title_candidates_1*
  generate_title_candidates: {
    system:
      'You are a creative writing assistant that writes titles. Propose 5 distinct alternative titles. Respond with ONLY a JSON array of strings.',
    validate: validateTitleCandidates,
  },
  // P1 / P3 [model generate]~ character_prompt_1 (+ character_regeneration_request_1) -> characters_1*
  generate_characters: {
    system: `You are a creative writing assistant that creates characters for a script. ${FORMAT.characters}`,
    validate: validateCharacters,
    buildPrompt: (prompt, params) => {
      if (params.request === 'add_one' && Array.isArray(params.characters)) {
        return `${prompt}\n\nExisting characters:\n${params.characters
          .map((c) => `- ${c.name}: ${c.description}`)
          .join('\n')}\n\nCreate exactly ONE new character who is different from all existing characters and adds new conflict. Return a JSON array with just that one character.`;
      }
      if (params.request === 'regenerate_all' && Array.isArray(params.characters) && params.characters.length) {
        return `${prompt}\n\nA previous attempt produced: ${params.characters
          .map((c) => c.name)
          .join(', ')}. The author wants a fresh, different cast. Create a completely new set of characters.`;
      }
      return prompt;
    },
  },
  // P1 / P4 [model generate]~ plot_prompt -> scenes*
  generate_scenes: {
    system: `You are a creative writing assistant that outlines the plot of a script as a sequence of scenes. Write 6-10 scenes. ${FORMAT.scenes}`,
    validate: validateScenes,
  },
  // P5 [model expand]~ plot_continuation_prompt_1 -> new scenes appended to make scenes_4
  expand_scenes: {
    system: `You are a creative writing assistant that continues a plot outline. Write 2-4 new scenes that follow on from the outline you are given. ${FORMAT.scenes}`,
    validate: validateScenes,
  },
  // P1 [model generate]~ location_prompts_1 -> locations_1*
  generate_location: {
    system:
      'You are a creative writing assistant that describes locations in a script. Respond with ONLY a JSON object {"name": string, "description": string}.',
    validate: (text, params) => validateLocation(text, params.name),
  },
  // P1 [model generate]~ dialogue_prompts_1 -> dialogues_1*
  generate_dialogue: {
    system: `You are a creative writing assistant that writes the dialogue of one scene of a script, about 12-30 lines long. ${FORMAT.dialogue}`,
    validate: validateDialogue,
  },
  // P8 [model expand]~ dialogue_continuation_prompt_1 -> continuation of dialogue_1
  expand_dialogue: {
    system: `You are a creative writing assistant that continues the dialogue of a scene, writing about 8-16 new lines that follow on naturally from the existing ones. Output only the new lines. ${FORMAT.dialogue}`,
    validate: validateDialogue,
  },
};

/** Run one model operation with validation and a single retry on invalid output. */
export async function runOp(op, prompt, params = {}, call = callModel) {
  const spec = OPS[op];
  if (!spec) throw new Error(`Unknown model operation: ${op}`);
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Empty prompt');
  const userPrompt = spec.buildPrompt ? spec.buildPrompt(prompt, params) : prompt;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? userPrompt : `${userPrompt}\n\n(Your previous reply was invalid: ${lastErr.message}. Follow the output format exactly.)`;
    const text = await call({ system: spec.system, prompt: p });
    try {
      return spec.validate(text, params);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
