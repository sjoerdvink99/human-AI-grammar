import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../server/tools.js';
import { validateTriggers } from '../server/models.js';

test('tool_3 place label: saved place, familiar, new, unknown', () => {
  const home = { name: 'Home', lat: 52.37, lon: 4.89, radius: 150 };
  assert.equal(T.tool3_extractPlaceLabel({ lat: 52.3701, lon: 4.8901 }, [home]), 'home');
  assert.equal(T.tool3_extractPlaceLabel({ lat: 52.4, lon: 4.9 }, [home], [{ lat: 52.4001, lon: 4.9 }]), 'familiar place');
  assert.equal(T.tool3_extractPlaceLabel({ lat: 48.85, lon: 2.35 }, [home]), 'new place');
  assert.equal(T.tool3_extractPlaceLabel(null, [home]), 'unknown');
});

test('tool_1 evaluate matches triggers by signal', () => {
  const triggers = [
    { id: 'a', label: 'Dog time', signal: 'visual', keywords: ['dog'] },
    { id: 'b', label: 'Laughs', signal: 'speech', keywords: ['laughter'] },
    { id: 'c', label: 'Live music', signal: 'sound', keywords: ['music'] },
  ];
  assert.equal(T.tool1_evaluateTriggers({ visualLabels: ['dogs', 'sofa'] }, triggers).triggerId, 'a');
  assert.equal(T.tool1_evaluateTriggers({ speechLabel: 'laughter' }, triggers).triggerId, 'b');
  assert.equal(T.tool1_evaluateTriggers({ soundLabels: ['music'] }, triggers).triggerId, 'c');
  assert.equal(T.tool1_evaluateTriggers({ visualLabels: ['cat'], soundLabels: ['quiet'] }, triggers).decision, 'skip');
});

test('tool_2 extracts time, place, names and keywords', () => {
  const { contextTags, contextSummary } = T.tool2_extractContext({
    transcript: 'We went to the beach with Maria and the beach was windy.', time: new Date(2026, 6, 4, 15).getTime(), placeLabel: 'new place', soundLevel: 0.1,
  });
  const v = (type) => contextTags.filter((t) => t.type === type).map((t) => t.value);
  assert.deepEqual(v('partOfDay'), ['afternoon']);
  assert.deepEqual(v('season'), ['summer']);
  assert.deepEqual(v('name'), ['Maria']);
  assert.ok(v('keyword').includes('beach'));
  assert.match(contextSummary, /Saturday afternoon/);
});

test('tool_1 expand / modify keep versions', () => {
  const { memories, memory } = T.tool1_expandMemories([], { id: 'm1', moment: {}, photo: 'p.jpg', entry: 'e1', followUp: 'q1' });
  assert.equal(memories.length, 1);
  T.tool1_modifyMemory(memory, { entry: 'e2', followUp: 'q2', question: 'q1', replyText: 'a1' });
  assert.equal(memory.entry, 'e2');
  assert.equal(memory.versions.length, 2);
  assert.equal(memory.conversation[0].answer, 'a1');
});

test('tool_1 compose story page places photos and escapes text', () => {
  const memories = [{ id: 'm1', photo: 'p1.jpg', moment: { photoCaption: 'A <dog>', time: 0 } }, { id: 'm2', photo: 'p2.jpg', moment: { photoCaption: 'Cake', time: 0 } }];
  const html = T.tool1_composeStoryPage({ title: 'T', story: 'Hello <b>\n[[photo:m1]]\nEnd', themes: [], memoryIds: ['m1', 'm2'] }, memories);
  assert.match(html, /\/media\/p1\.jpg/);
  assert.match(html, /class="gallery".*p2\.jpg/s);
  assert.match(html, /Hello &lt;b&gt;/);
});

test('validateTriggers drops invalid signals and empty keywords', () => {
  const out = validateTriggers([{ label: 'x', signal: 'smell', keywords: ['a'] }, { label: 'Dog', signal: 'visual', keywords: [' Dog '] }, { label: 'y', signal: 'sound', keywords: [] }]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].keywords, ['dog']);
});
