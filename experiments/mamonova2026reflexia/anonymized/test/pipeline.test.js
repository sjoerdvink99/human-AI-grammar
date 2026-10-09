import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as tools from '../server/tools.js';
import * as models from '../server/models.js';
import { setModelProvider, parseJsonReply } from '../server/llm.js';

const r1 = { name: 'Maya', age: '9', readingLevel: 'intermediate', interests: 'octopuses, volcanoes and building robots', goal: '' };

test('process 1 tool steps', async () => {
  const r2 = tools.extractInterests(r1);
  assert.deepEqual(r2, ['octopuses', 'volcanoes', 'building robots']);
  const r3 = tools.extractQueries(r2);
  assert.equal(r3.length, 3);
  const fakeFetch = async (url) => ({
    json: async () => (url.includes('list=search')
      ? { query: { search: [{ title: 'Octopus' }] } }
      : { title: 'Octopus', extract: 'An octopus has eight arms. It is clever. It lives in the sea. Extra.', content_urls: { desktop: { page: 'https://x' } } }),
  });
  const r4 = await tools.executeSearch(r3, { fetchImpl: fakeFetch });
  assert.equal(r4[0].title, 'Octopus');
  const r5 = tools.composeStorySpec(r4, r1);
  assert.equal(r5.facts[0].fact, 'An octopus has eight arms. It is clever. It lives in the sea.');
  assert.equal(r5.reader.age, 9);
});

test('executeSearch degrades offline', async () => {
  const r4 = await tools.executeSearch(['x'], { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(r4[0].source, 'offline');
});

test('profile validation rejects bad input', () => {
  assert.throws(() => tools.validateProfile({ name: '', age: 9, interests: 'x' }));
  assert.throws(() => tools.validateProfile({ name: 'A', age: 200, interests: 'x' }));
});

test('process 3 select loops through questions then ends', () => {
  const asked = [];
  for (let i = 0; i < 4; i++) {
    const { r10, r11 } = tools.selectQuestion({ r6: 'The Clever Octopus\n\nOnce…', askedIds: asked, topics: ['Octopus'] });
    assert.ok(r10.text && r11);
    asked.push(r10.id);
  }
  assert.equal(new Set(asked).size, 4);
  assert.equal(tools.selectQuestion({ r6: 'T\n\nx', askedIds: asked }), null);
});

test('model steps validate outputs', async () => {
  setModelProvider(async ({ role }) => (role === 'model_2'
    ? 'Here: <svg viewBox="0 0 10 10" onload="alert(1)"><script>x</script><rect/></svg>'
    : '```json\n{"title":"T","paragraphs":["a","b"]}\n```'));
  const r6 = await models.generateStory({ targetWords: 100, paragraphs: 2, reader: { readingLevel: 'beginner', age: 6, name: 'M' }, facts: [] });
  assert.equal(r6, 'T\n\na\n\nb');
  const r8 = await models.generateIllustration('a cat on a mat, warm colours');
  assert.ok(!r8.includes('script') && !r8.includes('onload') && r8.includes('xmlns'));
  setModelProvider(async () => '{"title":"T","paragraphs":[]}');
  await assert.rejects(models.generateStory({ targetWords: 1, paragraphs: 1, reader: { readingLevel: 'beginner', age: 6, name: 'M' }, facts: [] }));
  setModelProvider(null);
});

test('parseJsonReply finds embedded object', () => {
  assert.deepEqual(parseJsonReply('sure! {"a":1} done'), { a: 1 });
});
