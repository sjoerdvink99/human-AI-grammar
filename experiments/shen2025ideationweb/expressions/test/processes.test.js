import { test } from 'node:test';
import assert from 'node:assert/strict';
import { process1, process2, process3, process4, process5, process8, process9, validateIdeas } from '../server/processes.js';
import { composeAnalogyPrompt, composeNewCreationPrompt, SEMANTIC_DIMENSIONS } from '../server/prompts.js';
import { extractPath, ROOT_ID } from '../shared/ideaMap.js';
import { cosineDistance } from '../shared/distance.js';

const calls = [];
let n = 0;
globalThis.__modelStub = async ({ system, prompt, schema }) => {
  calls.push({ system, prompt, schema });
  if (schema.properties.vectors) {
    const dims = SEMANTIC_DIMENSIONS.length;
    return { vectors: [Array(dims).fill(0.9), Array(dims).fill(0.1)] };
  }
  const k = schema.properties.ideas.minItems;
  return { ideas: Array.from({ length: k }, () => ({ title: `Idea ${++n}`, description: `Description ${n}` })) };
};

const empty = { designTask: '', ideaMap: null, finalSolution: null };

test('process 1 builds an idea map rooted at the design task', async () => {
  const s = await process1(empty, 'Keep commuters dry');
  assert.equal(s.ideaMap.nodes[0].id, ROOT_ID);
  assert.equal(s.ideaMap.nodes.length, 6);
  assert.ok(s.ideaMap.nodes.slice(1).every((x) => x.author === 'ai' && x.origin === 'initial' && x.parentId === ROOT_ID));
  assert.match(calls.at(-1).prompt, /Keep commuters dry/);
});

test('processes 2–5, 8 and 9 update the shared idea map and final solution', async () => {
  let s = await process1(empty, 'Keep commuters dry');
  const first = s.ideaMap.nodes[1].id;

  let r = await process2(s, 'wildcard');
  s = r.session;
  assert.equal(r.idea.origin, 'standalone');
  assert.match(calls.at(-1).prompt, /wildcard/);
  assert.match(calls.at(-1).prompt, /Idea \d+: Description/); // idea_map in context

  r = process3(s, { mode: 'write', title: 'Umbrella vending', description: 'At stops' });
  s = r.session;
  assert.equal(r.idea.author, 'human');
  assert.throws(() => process3(s, { mode: 'sketch', title: 'x', description: '' }), /sketch/);

  r = await process4(s, { sourceId: first, targetDistance: 0.9 });
  s = r.session;
  assert.equal(r.idea.parentId, first);
  assert.equal(r.idea.distanceKind, 'target');
  assert.match(calls.at(-1).prompt, /FAR/);

  r = await process5(s, { sourceId: first, mode: 'reframe', title: 'Covered walkways', description: 'Build roofs' });
  s = r.session;
  assert.equal(r.idea.distanceKind, 'computed');
  assert.equal(r.computedDistance, 1); // opposite vectors in the stub
  assert.equal(calls.at(-1).system.startsWith('You are model_2'), true);

  const path = extractPath(s.ideaMap, r.idea.id);
  assert.deepEqual(path.chain.map((x) => x.id), [ROOT_ID, first, r.idea.id]);

  s = process8(s, r.idea.id);
  assert.equal(s.finalSolution.version, 1);
  s = process9(s, { title: 'Covered walkways v2', description: 'Refined' });
  assert.equal(s.finalSolution.version, 2);
  assert.equal(s.finalSolution.history.length, 2);
  assert.throws(() => process8(s, ROOT_ID));
});

test('validateIdeas rejects duplicates and empty ideas', () => {
  const map = { nodes: [{ title: 'Existing' }], links: [] };
  assert.throws(() => validateIdeas({ ideas: [{ title: 'existing', description: 'd' }] }, 1, map));
  assert.throws(() => validateIdeas({ ideas: [{ title: '', description: 'd' }] }, 1, map));
  assert.equal(validateIdeas({ ideas: [{ title: ' New ', description: 'd' }] }, 1, map)[0].title, 'New');
});

test('cosineDistance is 0 for equal, 1 for opposite vectors', () => {
  assert.equal(cosineDistance([0.9, 0.1], [0.9, 0.1]), 0);
  assert.equal(cosineDistance([0.9, 0.1], [0.1, 0.9]), 1);
  assert.equal(cosineDistance([0.5, 0.5], [0.5, 0.5]), 0);
});

test('prompts reject unknown inputs', async () => {
  const s = await process1(empty, 'task');
  assert.throws(() => composeNewCreationPrompt('t', s.ideaMap, 'bogus'));
  assert.throws(() => composeAnalogyPrompt(s.ideaMap, 'nope', 0.5));
});
