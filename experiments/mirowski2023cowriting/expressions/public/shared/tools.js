// Deterministic [tool ...] steps of the design. Shared by the browser (public/app.js) and the Node tests.
// Each function is named after the representation it produces.

import { PROMPT_SETS } from './promptSets.js';

const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
const key = (s) => norm(s).toLowerCase();

// P1 [human select] prompt_sets_1 -> prompt_prefixes_1
export function selectPromptPrefixes(promptSetId) {
  const set = PROMPT_SETS.find((p) => p.id === promptSetId);
  if (!set) throw new Error(`Unknown prompt set: ${promptSetId}`);
  return { ...set.prefixes };
}

// P1 [tool compose] -> title_prompt_1
export function composeTitlePrompt({ log_line, prompt_prefixes }) {
  return `${prompt_prefixes.title}\n\nLog line: ${norm(log_line)}`;
}

// P1 [tool compose] -> character_prompt_1
export function composeCharacterPrompt({ log_line, prompt_prefixes, title }) {
  return [
    prompt_prefixes.characters,
    '',
    `Title: ${norm(title)}`,
    `Log line: ${norm(log_line)}`,
  ].join('\n');
}

export function formatCharacters(characters) {
  return characters.map((c) => `- ${norm(c.name)}: ${norm(c.description)}`).join('\n');
}

export function formatScenes(scenes) {
  return scenes
    .map((s, i) => `${i + 1}. Place: ${norm(s.place)}\n   Plot element: ${norm(s.plot_element)}\n   Beat: ${norm(s.beat)}`)
    .join('\n');
}

// P1 [tool compose] -> plot_prompt_1 (with title); P4 [tool compose] -> plot_prompt_2 (title is not in P4's state)
export function composePlotPrompt({ log_line, prompt_prefixes, characters, title }) {
  const lines = [prompt_prefixes.plot, ''];
  if (title) lines.push(`Title: ${norm(title)}`);
  lines.push(`Log line: ${norm(log_line)}`, '', 'Characters:', formatCharacters(characters));
  return lines.join('\n');
}

// P5 [tool compose] -> plot_continuation_prompt_1, built from plot_prompt_1 and the edited scenes_3
export function composePlotContinuationPrompt({ plot_prompt, scenes }) {
  return [
    plot_prompt,
    '',
    'The outline so far (written and edited by the author; keep it unchanged):',
    formatScenes(scenes),
    '',
    `Continue the outline from scene ${scenes.length + 1}. Write only the new scenes that follow.`,
  ].join('\n');
}

// P1 [tool extract] scenes_1 -> location_names_1 (unique, in order of first appearance)
export function extractLocationNames(scenes) {
  const seen = new Set();
  const names = [];
  for (const s of scenes) {
    const k = key(s.place);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    names.push(norm(s.place));
  }
  return names;
}

// P1 [tool compose] -> location_prompts_1 (one per location name)
export function composeLocationPrompt({ log_line, prompt_prefixes, title, scenes, name }) {
  const beats = scenes.filter((s) => key(s.place) === key(name)).map((s) => `- ${norm(s.beat)}`);
  return [
    prompt_prefixes.location,
    '',
    `Title: ${norm(title)}`,
    `Log line: ${norm(log_line)}`,
    '',
    `Location: ${name}`,
    'What happens here:',
    beats.join('\n') || '- (no scenes yet)',
  ].join('\n');
}

export function findLocation(locations, place) {
  return locations.find((l) => key(l.name) === key(place)) || null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// P1 [tool match] scenes_1 + characters_1 -> scene_characters_1
// A character matches a scene when their full name or any name part of 3+ letters appears as a word in
// the scene's beat or plot element. Scenes that name nobody fall back to the whole cast.
export function matchSceneCharacters(scenes, characters) {
  return scenes.map((s) => {
    const text = `${s.beat} ${s.plot_element}`;
    const matched = characters
      .filter((c) => {
        const parts = [norm(c.name), ...norm(c.name).split(/[\s\-]+/)].filter(
          (p) => p.length >= 3 && !/^(the|dr\.?|mr\.?|mrs\.?|ms\.?|miss|captain|detective)$/i.test(p),
        );
        return parts.some((p) => new RegExp(`(^|[^\\p{L}])${escapeRe(p)}($|[^\\p{L}])`, 'iu').test(text));
      })
      .map((c) => c.name);
    return {
      scene_id: s.id,
      characters: matched.length ? matched : characters.map((c) => c.name),
      fallback: matched.length === 0,
    };
  });
}

// P1 [tool compose] -> dialogue_prompts_1 (one per scene)
export function composeDialoguePrompt({ log_line, prompt_prefixes, title, scenes, sceneIndex, locations, scene_characters, characters }) {
  const scene = scenes[sceneIndex];
  const prev = sceneIndex > 0 ? scenes[sceneIndex - 1] : null;
  const loc = findLocation(locations, scene.place);
  const names = (scene_characters.find((m) => m.scene_id === scene.id) || { characters: [] }).characters;
  const cast = characters.filter((c) => names.includes(c.name));
  const lines = [
    prompt_prefixes.dialogue,
    '',
    `Title: ${norm(title)}`,
    `Log line: ${norm(log_line)}`,
    '',
    `Scene ${sceneIndex + 1} of ${scenes.length}`,
    `Place: ${norm(scene.place)}`,
    `Description: ${loc ? norm(loc.description) : '(none)'}`,
    `Plot element: ${norm(scene.plot_element)}`,
    `Beat: ${norm(scene.beat)}`,
  ];
  if (prev) lines.push(`Previous beat: ${norm(prev.beat)}`);
  lines.push('', 'Characters in this scene:', formatCharacters(cast));
  return lines.join('\n');
}

// P8 [tool extract] dialogue_prompts_1 + dialogues_1 + dialogue_selection_1 -> dialogue_prompt_1 + dialogue_1
export function extractDialogue({ dialogue_prompts, dialogues, dialogue_selection }) {
  return {
    dialogue_prompt: dialogue_prompts[dialogue_selection] || '',
    dialogue: dialogues[dialogue_selection] || '',
  };
}

// P8 [tool compose] -> dialogue_continuation_prompt_1
export function composeDialogueContinuationPrompt({ dialogue_prompt, dialogue }) {
  return [
    dialogue_prompt,
    '',
    'The dialogue so far (keep it unchanged):',
    dialogue,
    '',
    'Continue the dialogue from where it stops. Write only the new lines.',
  ].join('\n');
}

// P8 [model expand] returns only the new lines; dialogue_2 is the old dialogue followed by them.
export function appendContinuation(dialogue, continuation) {
  return `${String(dialogue).replace(/\s+$/, '')}\n\n${String(continuation).trim()}`;
}

// P8 [tool modify] dialogues_1 + dialogue_2 -> dialogues_3
export function replaceDialogue(dialogues, sceneId, dialogue) {
  return { ...dialogues, [sceneId]: dialogue };
}

// P2 [tool extract] title_candidates_1 + title_selection_1 -> title_2
export function extractTitle(title_candidates, title_selection) {
  const t = title_candidates[title_selection];
  if (t == null) throw new Error('No title candidate at that index');
  return norm(t);
}

let sceneCounter = 0;
export function assignSceneIds(scenes) {
  return scenes.map((s) => ({ ...s, id: s.id || `s${Date.now().toString(36)}${(sceneCounter++).toString(36)}` }));
}

// P1 [tool compose] title_1 + scenes_1 + locations_1 + dialogues_1 -> script_1
export function composeScript({ title, scenes, locations, dialogues }) {
  const out = [norm(title).toUpperCase() || 'UNTITLED', ''];
  scenes.forEach((s, i) => {
    const loc = findLocation(locations, s.place);
    out.push(`SCENE ${i + 1}. ${norm(s.place).toUpperCase()}`);
    if (loc) out.push('', loc.description.trim());
    out.push('', `[${norm(s.plot_element)}] ${norm(s.beat)}`, '');
    const d = dialogues[s.id];
    out.push(d ? d.trim() : '(no dialogue yet)', '', '');
  });
  return out.join('\n').trimEnd() + '\n';
}
