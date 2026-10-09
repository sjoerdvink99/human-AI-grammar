import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/shared/tools.js';
import { runOp, validateScenes, validateCharacters, validateTitle, parseJson } from '../src/ops.js';

const prompt_prefixes = T.selectPromptPrefixes('drama');
const characters = [
  { name: 'Mara Quill', description: 'A lighthouse keeper.' },
  { name: 'Tobias', description: 'Her estranged brother.' },
];
const scenes = T.assignSceneIds([
  { place: 'Lighthouse', plot_element: 'Exposition', beat: 'Mara lights the lamp alone.' },
  { place: 'Harbour', plot_element: 'Inciting incident', beat: 'Tobias arrives with news.' },
  { place: ' lighthouse ', plot_element: 'Climax', beat: 'A storm hits.' },
]);

test('compose prompts include the representations of their state', () => {
  const title_prompt = T.composeTitlePrompt({ log_line: 'A keeper', prompt_prefixes });
  assert.match(title_prompt, /Log line: A keeper/);
  const plot = T.composePlotPrompt({ log_line: 'A keeper', prompt_prefixes, characters, title: 'Low Tide' });
  assert.match(plot, /Mara Quill/);
  assert.match(plot, /Title: Low Tide/);
  const plot2 = T.composePlotPrompt({ log_line: 'A keeper', prompt_prefixes, characters });
  assert.doesNotMatch(plot2, /Title:/);
});

test('extractLocationNames dedupes case/whitespace-insensitively', () => {
  assert.deepEqual(T.extractLocationNames(scenes), ['Lighthouse', 'Harbour']);
});

test('matchSceneCharacters matches name parts and falls back to the whole cast', () => {
  const m = T.matchSceneCharacters(scenes, characters);
  assert.deepEqual(m[0].characters, ['Mara Quill']);
  assert.deepEqual(m[1].characters, ['Tobias']);
  assert.equal(m[2].fallback, true);
  assert.equal(m[2].characters.length, 2);
});

test('dialogue prompt includes location description and matched cast only', () => {
  const locations = [{ name: 'Lighthouse', description: 'A tall white tower.' }];
  const scene_characters = T.matchSceneCharacters(scenes, characters);
  const p = T.composeDialoguePrompt({ log_line: 'x', prompt_prefixes, title: 't', scenes, sceneIndex: 0, locations, scene_characters, characters });
  assert.match(p, /A tall white tower/);
  assert.match(p, /Mara Quill/);
  assert.doesNotMatch(p, /Tobias/);
});

test('P8 extract / compose / modify', () => {
  const id = scenes[0].id;
  const { dialogue_prompt, dialogue } = T.extractDialogue({ dialogue_prompts: { [id]: 'P' }, dialogues: { [id]: 'MARA: Hi.' }, dialogue_selection: id });
  assert.equal(dialogue_prompt, 'P');
  const c = T.composeDialogueContinuationPrompt({ dialogue_prompt, dialogue });
  assert.match(c, /MARA: Hi\./);
  const d2 = T.appendContinuation(dialogue, 'TOBIAS: Hello.');
  const all = T.replaceDialogue({ [id]: dialogue, other: 'x' }, id, d2);
  assert.equal(all[id], 'MARA: Hi.\n\nTOBIAS: Hello.');
  assert.equal(all.other, 'x');
});

test('composeScript includes title, scenes, locations and dialogue', () => {
  const s = T.composeScript({ title: 'Low Tide', scenes, locations: [{ name: 'Lighthouse', description: 'Tower.' }], dialogues: { [scenes[0].id]: 'MARA: Hi.' } });
  assert.match(s, /^LOW TIDE/);
  assert.match(s, /SCENE 1\. LIGHTHOUSE\n\nTower\./);
  assert.match(s, /MARA: Hi\./);
  assert.match(s, /\(no dialogue yet\)/);
});

test('validators accept fenced JSON and reject junk', () => {
  assert.equal(validateTitle('"Low Tide"\n'), 'Low Tide');
  assert.equal(validateCharacters('```json\n[{"name":"A","description":"b"}]\n```').length, 1);
  assert.deepEqual(parseJson('Sure! {"a":1}'), { a: 1 });
  assert.throws(() => validateScenes('no json here'));
});

test('runOp retries once on invalid output', async () => {
  let calls = 0;
  const fake = async () => (++calls === 1 ? 'oops' : '[{"place":"P","plot_element":"E","beat":"B"}]');
  const out = await runOp('generate_scenes', 'prompt', {}, fake);
  assert.equal(calls, 2);
  assert.equal(out[0].place, 'P');
});
