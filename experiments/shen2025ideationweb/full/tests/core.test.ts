import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPath, inCreationOrder } from '../shared/graph.ts';
import { cosineDistance, weightedAnalogicalDistance } from '../server/distance.ts';
import { localEmbed, parseJsonReply } from '../server/llm.ts';
import { validateInitialIdeas, validateIdea, composeAnalogyPrompt } from '../server/prompts.ts';
import type { Idea, IdeaMap } from '../shared/types.ts';

const idea = (id: string, order: number): Idea => ({
  id, order, origin: 'ai', kind: 'initial', createdAt: '', x: 0, y: 0,
  object: `o${id}`, function: 'f', behavior: 'b', structure: 's',
});

test('extractPath returns root -> focused chain', () => {
  const map: IdeaMap = {
    ideas: [idea('a', 1), idea('b', 2), idea('c', 3), idea('d', 4)],
    edges: [
      { source: 'a', target: 'b', distance: 0.3, distanceKind: 'target' },
      { source: 'b', target: 'c', distance: 0.7, distanceKind: 'computed' },
      { source: 'a', target: 'd', distance: 0.1, distanceKind: 'target' },
    ],
  };
  const p = extractPath(map, 'c');
  assert.deepEqual(p.ideas.map((i) => i.id), ['a', 'b', 'c']);
  assert.equal(p.edges.length, 2);
  assert.deepEqual(extractPath(map, 'a').ideas.map((i) => i.id), ['a']);
  assert.deepEqual(inCreationOrder({ ...map, ideas: [...map.ideas].reverse() }).map((i) => i.order), [1, 2, 3, 4]);
});

test('weighted analogical distance is 0 for identical and grows with difference', () => {
  const t = ['object: bicycle', 'function: move a person', 'behavior: pedalling turns wheels', 'structure: frame, chain, two wheels'];
  const same = weightedAnalogicalDistance([...t, ...t].map(localEmbed));
  assert.equal(same, 0);
  const other = ['object: hot air balloon', 'function: move a person', 'behavior: heated air rises', 'structure: envelope, burner, basket'];
  const d = weightedAnalogicalDistance([...t, ...other].map(localEmbed));
  assert.ok(d > 0.3 && d <= 1, `distance ${d}`);
  assert.equal(cosineDistance([1, 0], [0, 1]), 1);
});

test('model output parsing and validation', () => {
  assert.deepEqual(parseJsonReply('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  const ok = { object: 'x', function: 'y', behavior: 'z', structure: 'w' };
  assert.equal(validateInitialIdeas([ok, ok, ok, ok]).length, 4);
  assert.throws(() => validateInitialIdeas([ok, ok, ok]));
  assert.throws(() => validateIdea({ ...ok, behavior: '' }));
  assert.match(composeAnalogyPrompt('task', ok, 0.9), /very far/);
});
