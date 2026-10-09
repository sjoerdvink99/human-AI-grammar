import test from 'node:test';
import assert from 'node:assert/strict';
import { makeOperations, DEFAULT_ADVISOR_PROMPT } from '../src/operations.js';
import { parseJsonReply } from '../src/llm.js';
import { ValidationError, validateFollowup } from '../src/validate.js';

const ctx = [{ question: 'How active are you?', answer: 'I walk 20 minutes a day.' }];
const fake = (reply, seen = []) => makeOperations(async (req) => { seen.push(req); return reply; });

test('intake question uses advisor_prompt as system', async () => {
  const seen = [];
  const r = await fake('Hi! How active are you?', seen).generateIntakeQuestion({ advisor_prompt: DEFAULT_ADVISOR_PROMPT });
  assert.equal(r.intake_question, 'Hi! How active are you?');
  assert.equal(seen[0].system, DEFAULT_ADVISOR_PROMPT);
});

test('followup returns question when topics uncovered', async () => {
  const r = await fake('```json\n{"covered_topics":["activity"],"uncovered_topics":["goals"],"all_covered":false,"question":"What are your goals?"}\n```')
    .generateFollowupQuestion({ advisor_prompt: 'x', activity_context: ctx });
  assert.equal(r.followup_question, 'What are your goals?');
  assert.equal(r.all_covered, false);
});

test('followup cannot claim all covered while listing uncovered topics', () => {
  const r = validateFollowup({ all_covered: true, uncovered_topics: ['routine'], question: 'When are you free?' });
  assert.equal(r.all_covered, false);
  assert.throws(() => validateFollowup({ all_covered: false, uncovered_topics: ['x'], question: null }), ValidationError);
});

test('activity options must be exactly three distinct', async () => {
  const two = JSON.stringify({ options: [{ title: 'A', description: 'a' }, { title: 'B', description: 'b' }] });
  await assert.rejects(fake(two).generateActivityOptions({ activity_summary: 's' }), ValidationError);
  const dup = JSON.stringify({ options: [{ title: 'A', description: 'a' }, { title: 'a', description: 'b' }, { title: 'C', description: 'c' }] });
  await assert.rejects(fake(dup).generateActivityOptions({ activity_summary: 's' }), ValidationError);
  const ok = JSON.stringify({ options: [{ title: 'A', description: 'a' }, { title: 'B', description: 'b' }, { title: 'C', description: 'c' }] });
  assert.equal((await fake(ok).generateActivityOptions({ activity_summary: 's' })).activity_options.length, 3);
});

test('counterproposal prompt built only from preferred option and reason', async () => {
  const seen = [];
  const reply = JSON.stringify({ title: 'T', description: 'D', rationale: 'R' });
  const r = await fake(reply, seen).generateCounterproposal({ preferred_option: { title: 'Swim', description: 'Swim 3x' }, preference_reason: 'I love water' });
  assert.deepEqual(r.counterproposal, { title: 'T', description: 'D', rationale: 'R' });
  assert.match(seen[0].prompt, /Swim 3x/);
  assert.match(seen[0].prompt, /I love water/);
});

test('modify requires a negotiation response', async () => {
  await assert.rejects(fake('{}').modifyCounterproposal({ counterproposal: { title: 'T', description: 'D' }, negotiation_response: ' ' }), ValidationError);
});

test('parseJsonReply tolerates prose around JSON', () => {
  assert.deepEqual(parseJsonReply('Sure: {"a":1} done'), { a: 1 });
});
