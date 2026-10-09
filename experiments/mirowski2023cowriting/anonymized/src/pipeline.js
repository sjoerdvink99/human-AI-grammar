// Every transformation of design.json, named after the operation it implements.
// [tool ...] steps are pure functions; [model ...] steps go through callModel / callModelJson.
import { callModel, callModelJson } from './model.js';
import { PRESETS } from './presets.js';

const SYSTEM = 'You are a co-writing assistant for scripts and screenplays. Follow the requested output format exactly and output nothing else.';

// ---------- process 1: [human select] r2 -> r3 ----------
/** r2 (preset record) -> r3 (instruction language)*: the preset's per-stage guidance texts. */
export function selectPreset(presetId) {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(`unknown preset ${presetId}`);
  return Object.entries(preset.guidance).map(([stage, text]) => ({ stage, text }));
}

const guide = (r3, stage) => (r3 || []).filter((g) => g.stage === stage).map((g) => g.text).join('\n') || '(none)';

const fmtCharacters = (r7) => (r7 || []).map((c) => `- ${c.name}: ${c.description}`).join('\n') || '(none)';
const fmtScenes = (r9) => (r9 || []).map((s, i) => `${i + 1}. Place: ${s.place} | Plot element: ${s.plotElement} | Beat: ${s.beat}`).join('\n');

function requireText(name, v) {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} is required`);
  return v.trim();
}

// ---------- [tool compose] r1 + r3 -> r4 (title prompt) ----------
export function composeTitlePrompt(r1, r3) {
  return `TASK: TITLE\nLogline: ${requireText('logline', r1)}\nStyle guidance: ${guide(r3, 'title')}\n\nWrite one title for this story. Output only the title, no quotes.`;
}

// ---------- [model generate]~ r4 -> r5 (title) ----------
export async function generateTitle(r4) {
  const t = (await callModel(r4, { system: SYSTEM })).trim().split('\n')[0].replace(/^["'*#\s]+|["'*\s]+$/g, '');
  return requireText('title', t);
}

// ---------- process 2: [model generate]~ r4 -> r17* (title candidates) ----------
export async function generateTitleCandidates(r4, n = 5) {
  const prompt = r4.replace('TASK: TITLE', 'TASK: TITLE_CANDIDATES').replace(/Write one title[\s\S]*$/, `Write ${n} different candidate titles. Output a JSON array of ${n} strings.`);
  const list = await callModelJson(prompt, (v) => {
    if (!Array.isArray(v) || !v.length || !v.every((s) => typeof s === 'string' && s.trim())) throw new Error('expected a non-empty array of strings');
  }, { system: SYSTEM });
  return list.map((s) => s.trim());
}

// ---------- process 2: [tool extract] r17* + r18 -> r5_2 ----------
export function pickCandidate(r17, r18) {
  if (!Array.isArray(r17) || r18 < 0 || r18 >= r17.length) throw new Error('invalid candidate selection');
  return r17[r18];
}

// ---------- [tool compose] r1 + r3 + r5 -> r6 (characters prompt) ----------
export function composeCharactersPrompt(r1, r3, r5) {
  return `TASK: CHARACTERS\nTitle: ${requireText('title', r5)}\nLogline: ${requireText('logline', r1)}\nStyle guidance: ${guide(r3, 'characters')}`;
}

const CHAR_FORMAT = 'Output a JSON array of objects with fields "name" (string) and "description" (string).';
function checkCharacters(v) {
  if (!Array.isArray(v) || !v.length) throw new Error('expected a non-empty array');
  for (const c of v) if (!c || typeof c.name !== 'string' || !c.name.trim() || typeof c.description !== 'string' || !c.description.trim()) throw new Error('each character needs name and description');
}
const cleanCharacters = (v) => v.map((c) => ({ name: c.name.trim(), description: c.description.trim() }));

// ---------- [model generate]~ r6 (+ r19 in process 3) -> r7* (characters) ----------
/**
 * r19 (instruction categorical): 'regenerate' replaces the cast, 'add' appends one new character.
 * Process 1 uses 'regenerate' on an empty cast.
 */
export async function generateCharacters(r6, r7 = [], r19 = 'regenerate') {
  if (!['regenerate', 'add'].includes(r19)) throw new Error('character action must be add or regenerate');
  if (r19 === 'add') {
    const prompt = `${r6.replace('TASK: CHARACTERS', 'TASK: CHARACTERS_ADD')}\nExisting characters:\n${fmtCharacters(r7)}\n\nCreate exactly ONE new character who does not duplicate the existing ones. ${CHAR_FORMAT} (array of length 1)`;
    const added = await callModelJson(prompt, checkCharacters, { system: SYSTEM });
    const names = new Set(r7.map((c) => c.name.toLowerCase()));
    const fresh = cleanCharacters(added).filter((c) => !names.has(c.name.toLowerCase())).slice(0, 1);
    if (!fresh.length) throw new Error('model returned a duplicate character; try again');
    return [...r7, ...fresh];
  }
  const prompt = `${r6}\n\nCreate the main cast (3 to 6 characters). ${CHAR_FORMAT}`;
  return cleanCharacters(await callModelJson(prompt, checkCharacters, { system: SYSTEM }));
}

// ---------- [tool compose] r1 + r3 + r7 -> r8 (plot prompt) ----------
export function composePlotPrompt(r1, r3, r7) {
  return `TASK: PLOT\nLogline: ${requireText('logline', r1)}\nCharacters:\n${fmtCharacters(r7)}\nStyle guidance: ${guide(r3, 'plot')}`;
}

const SCENE_FORMAT = 'Output a JSON array of scene objects with fields "place" (short location name, reuse the exact same name when a place recurs), "plotElement" (the dramatic function, e.g. "Inciting incident") and "beat" (1-3 sentences of what happens, naming characters).';
function checkScenes(v) {
  if (!Array.isArray(v) || !v.length) throw new Error('expected a non-empty array');
  for (const s of v) if (!s || typeof s.place !== 'string' || !s.place.trim() || typeof s.beat !== 'string' || !s.beat.trim()) throw new Error('each scene needs place and beat');
}
const cleanScenes = (v) => v.map((s) => ({ place: s.place.trim(), plotElement: String(s.plotElement || '').trim(), beat: s.beat.trim() }));

// ---------- [model generate]~ r8 -> r9* (scenes) ----------
export async function generateScenes(r8) {
  return cleanScenes(await callModelJson(`${r8}\n\nWrite the plot outline as 5 to 9 scenes. ${SCENE_FORMAT}`, checkScenes, { system: SYSTEM }));
}

// ---------- process 5: [tool compose] r8 + r9 -> r20; [model expand]~ -> r9_4 ----------
export function composePlotContinuationPrompt(r8, r9) {
  return `${requireText('plot prompt', r8).replace('TASK: PLOT', 'TASK: PLOT_CONTINUE')}\nScenes so far:\n${fmtScenes(r9)}`;
}
export async function expandScenes(r20, r9) {
  const more = await callModelJson(`${r20}\n\nContinue the outline with 1 to 3 NEW scenes that follow the last one. Do not repeat existing scenes. ${SCENE_FORMAT}`, checkScenes, { system: SYSTEM });
  return [...r9, ...cleanScenes(more)];
}

// ---------- [tool extract] r9* -> r10* (unique place names) ----------
export const normPlace = (p) => p.trim().toLowerCase().replace(/^(the|a|an)\s+/, '').replace(/\s+/g, ' ');
export function extractPlaces(r9) {
  const seen = new Map();
  for (const s of r9) if (!seen.has(normPlace(s.place))) seen.set(normPlace(s.place), s.place.trim());
  return [...seen.values()];
}

// ---------- [tool compose] r1 + r3 + r5 + r10* -> r11* (location prompts) ----------
export function composeLocationPrompts(r1, r3, r5, r10) {
  return r10.map((place) => `TASK: LOCATION\nTitle: ${r5}\nLogline: ${r1}\nStyle guidance: ${guide(r3, 'location')}\nPlace: ${place}\n\nDescribe this place as it appears in the story. Output only the description prose.`);
}

// ---------- [model generate]~ r11* -> r12* (locations) ----------
export async function generateLocations(r11, r10) {
  const descs = await mapLimit(r11, 3, (p) => callModel(p, { system: SYSTEM }));
  return r10.map((place, i) => ({ place, description: requireText('location description', descs[i]) }));
}

// ---------- [tool match] r9* + r12* -> r13* (scene -> location) ----------
export function matchScenesToLocations(r9, r12) {
  return r9.map((s, sceneIndex) => {
    const key = normPlace(s.place);
    let locationIndex = r12.findIndex((l) => normPlace(l.place) === key);
    if (locationIndex < 0) locationIndex = r12.findIndex((l) => normPlace(l.place).includes(key) || key.includes(normPlace(l.place)));
    return { sceneIndex, locationIndex };
  });
}

// ---------- [tool compose] r1 + r3 + r5 + r7 + r9 + r12 + r13 -> r14* (dialogue prompts) ----------
export function composeDialoguePrompts(r1, r3, r5, r7, r9, r12, r13) {
  return r9.map((s, i) => {
    const m = r13.find((x) => x.sceneIndex === i);
    const loc = m && m.locationIndex >= 0 ? r12[m.locationIndex].description : '(no description)';
    const prev = i > 0 ? r9[i - 1].beat : '(this is the first scene)';
    return `TASK: DIALOGUE\nTitle: ${r5}\nLogline: ${r1}\nCharacters:\n${fmtCharacters(r7)}\nStyle guidance: ${guide(r3, 'dialogue')}\n\nScene ${i + 1} of ${r9.length}\nPlace: ${s.place}\nPlace description: ${loc}\nPlot element: ${s.plotElement}\nPrevious beat: ${prev}\nThis beat: ${s.beat}\n\nWrite the dialogue for this scene in screenplay format: character name in CAPITALS on its own line, then the line; stage directions in parentheses. Output only the dialogue.`;
  });
}

// ---------- [model generate]~ r14* -> r15* (dialogues) ----------
export async function generateDialogues(r14) {
  const out = await mapLimit(r14, 3, (p) => callModel(p, { system: SYSTEM }));
  return out.map((d) => requireText('dialogue', d));
}

// ---------- process 8 ----------
/** [tool extract] r14* + r15* + r23 -> r24 + r25 */
export function extractDialogue(r14, r15, r23) {
  if (r23 < 0 || r23 >= r15.length) throw new Error('invalid dialogue selection');
  return { r24: r14[r23], r25: r15[r23] };
}
/** [tool compose] r24 + r25 -> r26 */
export function composeDialogueContinuationPrompt(r24, r25) {
  return `${r24.replace('TASK: DIALOGUE', 'TASK: DIALOGUE_CONTINUE')}\n\nDialogue so far:\n${r25}\n\nContinue this scene's dialogue from where it stops (about 6-12 more lines), staying within this beat. Output only the NEW lines.`;
}
/** [model expand]~ r26 + r25 -> r25_2 */
export async function expandDialogue(r26, r25) {
  const more = requireText('continuation', await callModel(r26, { system: SYSTEM }));
  return `${r25.trimEnd()}\n\n${more}`;
}
/** [tool modify] r15* + r23 + r25_2 -> r15_3 */
export function replaceDialogue(r15, r23, r25) {
  return r15.map((d, i) => (i === r23 ? r25 : d));
}

// ---------- [tool compose] r5 + r9 + r12 + r15 -> r16 (script) ----------
export function composeScript(r5, r9, r12, r15, r13 = matchScenesToLocations(r9, r12)) {
  const parts = [r5.toUpperCase(), ''];
  r9.forEach((s, i) => {
    const m = r13.find((x) => x.sceneIndex === i);
    const loc = m && m.locationIndex >= 0 ? r12[m.locationIndex] : null;
    parts.push(`SCENE ${i + 1}. ${s.place.toUpperCase()}`);
    if (loc) parts.push(`(${loc.description})`);
    parts.push(`[${s.plotElement ? s.plotElement + ': ' : ''}${s.beat}]`, '', (r15[i] || '').trim(), '', '');
  });
  return parts.join('\n').trimEnd() + '\n';
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}
