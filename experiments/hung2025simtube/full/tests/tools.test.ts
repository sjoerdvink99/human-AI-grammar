import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cosine, scorePersonas, selectPersonas } from '../server/tools/retrieval.ts';
import { addTopLevelComment, appendExchange, composeCommentTree, findComment, selectThreads } from '../server/tools/threads.ts';
import { hashedEmbedding } from '../server/models/embed.ts';
import type { Persona } from '../shared/types.ts';

const personas: Persona[] = [
  { id: 'a', name: 'cook', description: 'loves cooking recipes' },
  { id: 'b', name: 'gamer', description: 'plays video games' },
  { id: 'c', name: 'baker', description: 'bakes bread and cooking pastries' },
];

test('tool_2 match + select ranks by cosine similarity', () => {
  const kw = hashedEmbedding('cooking recipes pastries');
  const scores = scorePersonas(kw, personas.map((p) => hashedEmbedding(p.description)), personas);
  const top = selectPersonas(scores, personas, 2).map((p) => p.id);
  assert.deepEqual(top.sort(), ['a', 'c']);
  assert.ok(Math.abs(cosine([1, 0], [1, 0]) - 1) < 1e-9);
});

test('tool_3 select never picks the original commenter to reply', () => {
  const primary = personas.map((p, i) => ({ id: `c${i}`, personaId: p.id, text: 'x'.repeat(10 + i) }));
  const plans = selectThreads(primary, personas, 42, 2);
  assert.equal(plans.length, 2);
  for (const pl of plans) {
    const owner = primary.find((c) => c.id === pl.commentId)!.personaId;
    assert.ok(pl.personaIds.length >= 1 && pl.personaIds.length <= 2);
    assert.ok(!pl.personaIds.includes(owner));
  }
});

test('tool_3 compose builds the tree and appends exchanges', () => {
  const primary = [{ id: 'c0', personaId: 'a', text: 'nice' }];
  let tree = composeCommentTree(primary, [{ parentId: 'c0', personaId: 'b', text: 'agree' }, { parentId: 'zz', personaId: 'b', text: 'orphan' }], personas);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].replies.length, 1);
  const replyId = tree[0].replies[0].id;
  const gen = { ...tree[0].replies[0], id: 'g1', text: 'thanks!' };
  tree = appendExchange(tree, replyId, 'thank you', 'Me', gen);
  assert.equal(tree[0].replies.length, 3);
  assert.equal(tree[0].replies[1].isCreator, true);
  assert.equal(findComment(tree, 'g1')?.root.id, 'c0');
  tree = addTopLevelComment(tree, { ...gen, id: 'top', replies: [] });
  assert.equal(tree[0].id, 'top');
});
