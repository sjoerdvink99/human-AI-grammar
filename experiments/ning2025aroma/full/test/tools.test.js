import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCaptions, tool1_segmentTranscript, tool1_composeRecipe, createSession, tool6_composeObservation, tool6_composeConversation, tool6_match, tool1_composeGroundedPrompt } from '../server/tools.js';
import { parsePlaybackInstruction } from '../public/js/player.js';

const VTT = `WEBVTT

00:00:01.000 --> 00:00:04.000
First, heat two tablespoons of oil

00:00:04.000 --> 00:00:06.500
in a pan. Then add the onions.

00:00:07.000 --> 00:00:10.000
Stir until they turn golden!`;

test('parseCaptions reads VTT and SRT', () => {
  assert.equal(parseCaptions(VTT).length, 3);
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nHello there.\n\n2\n00:00:02,000 --> 00:00:03,000\n<i>Next</i> step.';
  assert.deepEqual(parseCaptions(srt).map((c) => c.text), ['Hello there.', 'Next step.']);
});

test('tool_1 segments cues into timed sentences', () => {
  const s = tool1_segmentTranscript(parseCaptions(VTT));
  assert.deepEqual(s.map((x) => x.text), ['First, heat two tablespoons of oil in a pan.', 'Then add the onions.', 'Stir until they turn golden!']);
  assert.equal(s[0].start, 1);
  assert.ok(s[1].start > s[0].start && s[1].end <= 6.5);
  assert.deepEqual(s.map((x) => x.index), [0, 1, 2]);
});

test('tool_1 compose builds recipe_knowledge', () => {
  const t = tool1_segmentTranscript(parseCaptions(VTT));
  const r = tool1_composeRecipe({ title: 'Onions', transcript: t, visual_descriptions: ['oil in pan', 'onions', 'golden onions'], sound_descriptions: ['sizzle', '', ''], ingredients: ['Oil', 'onion', 'oil'] });
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].sound, 'sizzle');
  assert.deepEqual(r.ingredients, ['oil', 'onion']);
});

test('tool_6 stores and retrieves session memory', () => {
  const s = createSession('abcdef', 'r');
  tool6_composeObservation(s, 'The cook pours salt into the pot of boiling water.', { step_index: 1, status: 'on_track' });
  tool6_composeObservation(s, 'Onions are being chopped on a board.', { step_index: 2, status: 'on_track' });
  tool6_composeConversation(s, { thread_id: 't1', role: 'cook', text: 'how many onions?', event: 'ingredient' });
  assert.equal(s.version, 4);
  const m = tool6_match(s, 'did I add salt already?', 'memory');
  assert.ok(m.history.some((h) => h.text.includes('salt')));
  assert.equal(m.current_step, 2);
  const recipe = tool1_composeRecipe({ title: 'x', transcript: [{ index: 1, start: 0, end: 1, text: 'Add salt' }, { index: 2, start: 1, end: 2, text: 'Chop onions' }] });
  const p = tool1_composeGroundedPrompt({ recipe, scene_observation: s.scene_observation, query: 'is the salt enough', event: 'doneness_check', retrieved_context: m });
  assert.match(p, /REQUEST TYPE: doneness_check/);
  assert.match(p, /Chop onions/);
});

test('tool_5 parses playback commands', () => {
  assert.equal(parsePlaybackInstruction('Pause it'), 'pause');
  assert.equal(parsePlaybackInstruction('play'), 'play');
  assert.equal(parsePlaybackInstruction('play that again'), 'replay');
  assert.equal(parsePlaybackInstruction('stop the video'), 'stop');
  assert.equal(parsePlaybackInstruction('banana'), null);
});
