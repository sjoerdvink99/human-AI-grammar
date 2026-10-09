import test from 'node:test';
import assert from 'node:assert/strict';
import { setModelProvider, extractJson } from '../lib/model.js';
import * as ops from '../lib/operations.js';
import { defaultReviewChain, validateReviewChain } from '../lib/reviewChain.js';
import { createServer, ROUTES } from '../server.js';

const stub = (answer) => {
  const calls = [];
  setModelProvider(async (opts) => { calls.push(opts); return typeof answer === 'function' ? answer(opts) : answer; });
  return calls;
};

test('extractProblems uses the review chain prompt and cleans the list', async () => {
  const chain = defaultReviewChain();
  chain.nodes[0].prompt = 'CUSTOM EXTRACT PROMPT';
  const calls = stub({ problems: [' Too long ', 'too long', '', 'Walls of text'] });
  const { problems } = await ops.extractProblems({ review_chain: chain, original_feedback: 'It was too long.' });
  assert.deepEqual(problems, ['Too long', 'Walls of text']);
  assert.match(calls[0].prompt, /CUSTOM EXTRACT PROMPT/);
});

test('generateSuggestions aligns one suggestion per problem and rejects mismatches', async () => {
  stub({ suggestions: ['Cut slides', 'Use bullets'] });
  const { suggestions } = await ops.generateSuggestions({ review_chain: defaultReviewChain(), problems: ['a', 'b'] });
  assert.deepEqual(suggestions, [{ problem: 0, text: 'Cut slides' }, { problem: 1, text: 'Use bullets' }]);
  stub({ suggestions: ['only one'] });
  await assert.rejects(ops.generateSuggestions({ review_chain: defaultReviewChain(), problems: ['a', 'b'] }));
});

test('composeReview includes human-edited suggestions', async () => {
  const calls = stub({ review: 'Great work!' });
  const { review } = await ops.composeReview({
    review_chain: defaultReviewChain(), problems: ['a'], suggestions: [{ problem: 0, text: 'EDITED IDEA' }],
  });
  assert.equal(review, 'Great work!');
  assert.match(calls[0].prompt, /EDITED IDEA/);
});

test('prompted suggestions use the ideation prompt', async () => {
  const calls = stub({ suggestions: ['x'] });
  await ops.generatePromptedSuggestions({ review_chain: defaultReviewChain(), problems: ['p'], ideation_prompt: 'BE WILD' });
  assert.match(calls[0].prompt, /BE WILD/);
});

test('review chain validation', () => {
  assert.throws(() => validateReviewChain({ nodes: [], edges: [] }));
  const c = defaultReviewChain();
  c.nodes[1].prompt = ' ';
  assert.throws(() => validateReviewChain(c));
});

test('flashcard pipeline keeps items aligned', async () => {
  stub({ english_examples: ['One coffee please', 'Where is the metro?'] });
  const { english_examples } = await ops.generateEnglishExamples({ interaction_types: ['cafe', 'directions'] });
  assert.equal(english_examples[1].type, 'directions');
  stub({ french_examples: ['Un café'] });
  await assert.rejects(ops.translateToFrench({ english_examples }));
});

test('relevant constraints are a subset of the given constraints', async () => {
  stub({ relevant_constraints: ['2. Start at zero', 'Invented rule'] });
  const { relevant_constraints } = await ops.extractRelevantConstraints({
    visualization_description: 'a bar chart', visualization_constraints: ['Use a title', 'Start at zero'],
  });
  assert.deepEqual(relevant_constraints, ['Start at zero']);
});

test('fixVisualization validates the revised spec', async () => {
  const spec = { mark: 'bar', encoding: {} };
  stub({ vegalite_spec: JSON.stringify({ mark: 'bar', title: 'Sales' }) });
  const { vegalite_spec } = await ops.fixVisualization({ vegalite_spec: spec, validation: 'missing title' });
  assert.equal(vegalite_spec.title, 'Sales');
  stub({ vegalite_spec: 'not json' });
  await assert.rejects(ops.fixVisualization({ vegalite_spec: spec, validation: 'x' }));
});

test('categorical labels are enforced', async () => {
  stub({ shorthand_type: 'nonsense' });
  await assert.rejects(ops.classifyShorthand({ entered_text: 'brb' }));
  stub({ phrase_type: 'question' });
  assert.deepEqual(await ops.classifyPhrase({ entered_text: 'Can you' }), { phrase_type: 'question' });
});

test('completions must continue the entered text', async () => {
  stub({ completions: ['Can you help me?', 'Something else', 'can you call me'] });
  const { completions } = await ops.generateCompletions({ entered_text: 'Can you', phrase_type: 'question' });
  assert.deepEqual(completions, ['Can you help me?', 'can you call me']);
});

test('extractJson handles fenced output', () => {
  assert.deepEqual(extractJson('here:\n```json\n{"a":1}\n```'), { a: 1 });
});

test('every route is wired and the server answers', async () => {
  assert.equal(Object.keys(ROUTES).length, 18);
  stub({ traits: ['fast'] });
  const server = createServer().listen(0);
  const port = server.address().port;
  const res = await fetch(`http://localhost:${port}/api/metaphors/traits`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ concept: 'cheetah' }),
  });
  assert.deepEqual(await res.json(), { traits: ['fast'] });
  const bad = await fetch(`http://localhost:${port}/api/metaphors/traits`, { method: 'POST', body: '{}' });
  assert.equal(bad.status, 400);
  const html = await fetch(`http://localhost:${port}/`);
  assert.equal(html.status, 200);
  server.close();
});
