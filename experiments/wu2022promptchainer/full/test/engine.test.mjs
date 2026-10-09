import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extractHandles, fillTemplate, syncHandles, makeNode, splitList } from '../public/shared/chain.mjs';
import { runChain, cacheForResume, matchCategory } from '../server/engine.mjs';

const load = async (f) => JSON.parse(await readFile(new URL(`../examples/${f}.json`, import.meta.url), 'utf8'));

// Fake provider: deterministic answers keyed on the prompt.
function fake(rules) {
  const calls = [];
  const fn = async ({ role, prompt }) => {
    calls.push({ role, prompt });
    for (const [re, ans] of rules) if (re.test(prompt)) return typeof ans === 'function' ? ans(prompt) : ans;
    return 'default';
  };
  fn.calls = calls;
  return fn;
}

test('process 2: extract handles and sync edges', () => {
  assert.deepEqual(extractHandles('Hi {{name}}, {{ topic }} and {{name}}'), ['name', 'topic']);
  const n = makeNode('llm', { id: 'a', prompt: '{{x}} {{y}}' });
  const chain = { nodes: [makeNode('input', { id: 'i' }), n], edges: [{ id: 'e1', from: 'i', to: 'a', toHandle: 'x' }, { id: 'e2', from: 'i', to: 'a', toHandle: 'y' }] };
  chain.nodes[1].prompt = 'only {{x}}';
  const chain2 = syncHandles(chain, 'a');
  assert.deepEqual(chain2.nodes[1].inputs, ['x']);
  assert.equal(chain2.edges.length, 1);
});

test('process 3: fill template', () => {
  assert.equal(fillTemplate('Q: {{q}}', { q: 'hello' }), 'Q: hello');
});

test('split list helper', () => {
  assert.deepEqual(splitList('1. Queen\n2. ABBA\n3) Muse'), ['Queen', 'ABBA', 'Muse']);
  assert.deepEqual(splitList('Adele, Drake'), ['Adele', 'Drake']);
});

test('categorical validation', () => {
  assert.equal(matchCategory('Non_toxic.', ['toxic', 'non_toxic']), 'non_toxic');
  assert.equal(matchCategory('toxic', ['toxic', 'non_toxic']), 'toxic');
  assert.equal(matchCategory('High-end', ['discount', 'high_end', 'generic']), 'high_end');
  assert.equal(matchCategory('maybe', ['a', 'b']), null);
});

test('process 6: music fact branch', async () => {
  const chain = await load('1-music-chatbot');
  const provider = fake([[/about music/, 'music'], [/intent/, 'artist_facts'], [/numbered list/, '1. Queen\n2. ABBA']]);
  const r = await runChain(chain, { input: 'Best 70s bands?', provider });
  assert.equal(r.status, 'done');
  assert.deepEqual(r.outputs[0].value, ['Queen', 'ABBA']);
  assert.ok(r.trace.find((e) => e.nodeId === 'draft_reply').skipped);
});

test('process 8: toxic replies are filtered', async () => {
  const chain = await load('1-music-chatbot');
  const provider = fake([[/about music/, 'not_music'], [/friendly music chatbot/, 'You are dumb'], [/toxicity|Text:/, 'toxic']]);
  const r = await runChain(chain, { input: 'hi', provider });
  assert.equal(r.outputs.length, 0);
  const p2 = fake([[/about music/, 'not_music'], [/friendly music chatbot/, 'Hello!'], [/Text:/, 'non_toxic']]);
  const r2 = await runChain(chain, { input: 'hi', provider: p2 });
  assert.equal(r2.outputs[0].value, 'Hello!');
  assert.ok(p2.calls.some((c) => c.role === 'model_2'));
});

test('process 5: rerun downstream from edited output reuses upstream', async () => {
  const chain = await load('2-ad-generator');
  const provider = fake([[/Classify the product/, 'discount'], [/budget/, 'Cheap ad'], [/premium/, 'Lux ad']]);
  const r = await runChain(chain, { input: 'cheap, sturdy', provider });
  assert.equal(r.outputs[0].value, 'Cheap ad');
  const before = provider.calls.length;
  const overrides = { review_class: 'high_end' };
  const cached = cacheForResume(chain, r.trace, Object.keys(overrides));
  const r2 = await runChain(chain, { input: 'cheap, sturdy', provider, cached, overrides });
  assert.equal(r2.outputs[0].value, 'Lux ad');
  assert.equal(provider.calls.length - before, 1); // only the luxury prompt ran
});

test('process 10: list mapping, labels and zip', async () => {
  const chain = await load('3-vacation-photos');
  const provider = fake([
    [/List 6 vacation/, '1. Surfing\n2. Skiing\n3. Hiking'],
    [/typically done in summer/, (p) => (p.includes('Skiing') ? 'not_summer' : 'summer')],
    [/destination per activity/, '1. Bali\n2. Alps'],
    [/imaginary vacation photo/, (p) => p.match(/"(.*)" in (.*)\./).slice(1).join('@')],
  ]);
  const r = await runChain(chain, { input: 'adventure', provider });
  assert.deepEqual(r.outputs[0].value, ['Surfing@Bali', 'Hiking@Alps']);
});

test('process 11: human select pauses, then resumes', async () => {
  const chain = await load('4-story-writer');
  let k = 0;
  const provider = fake([[/story spine/, () => `1. Once ${++k}\n2. Until finally`], [/Expand this plot point/, (p) => `P(${p.split('Plot point: ')[1]})`]]);
  const r = await runChain(chain, { input: 'a brave mouse', provider });
  assert.equal(r.status, 'paused');
  const sel = r.trace.find((e) => e.status === 'awaiting');
  assert.equal(sel.options.length, 3);
  const overrides = { story_spine: sel.options[1] };
  const r2 = await runChain(chain, { input: 'a brave mouse', provider, overrides, cached: cacheForResume(chain, r.trace, ['story_spine']) });
  assert.equal(r2.status, 'done');
  assert.equal(r2.outputs[0].value, 'P(Once 2)\n\nP(Until finally)\n\nThe End.');
});

test('breakpoint pauses after node', async () => {
  const chain = await load('2-ad-generator');
  chain.nodes.find((n) => n.id === 'review_class').breakpoint = true;
  const r = await runChain(chain, { input: 'x', provider: fake([[/Classify/, 'generic']]) });
  assert.equal(r.status, 'paused');
  assert.equal(r.trace.find((e) => e.nodeId === 'review_class').status, 'paused');
});
