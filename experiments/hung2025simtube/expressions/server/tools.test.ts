import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addReply, addTopLevel, composeComments, composePanels, cosine, matchPersonas, newComment, selectPersonas, selectThreads, threadRoot } from './tools.ts';
import type { Persona } from './types.ts';

const personas: Persona[] = [
  { id: 'a', name: 'A', description: 'a' },
  { id: 'b', name: 'B', description: 'b' },
  { id: 'c', name: 'C', description: 'c' },
];

test('composePanels assigns transcript segments to frame windows', () => {
  const frames = [{ index: 0, time: 2, file: 'f0' }, { index: 1, time: 6, file: 'f1' }];
  const panels = composePanels(frames, { text: '', engine: 'x', segments: [{ start: 0, end: 3, text: 'hello' }, { start: 5, end: 8, text: 'world' }] }, 8);
  assert.equal(panels[0].dialogue, 'hello');
  assert.equal(panels[1].dialogue, 'world');
  assert.equal(panels[1].end, 8);
});

test('match + select picks top-K by cosine similarity', () => {
  const scores = matchPersonas([1, 0], [[0, 1], [1, 0], [0.7, 0.7]], personas);
  assert.ok(Math.abs(cosine([1, 0], [1, 0]) - 1) < 1e-9);
  assert.deepEqual(selectPersonas(scores, personas, 2).map((p) => p.id), ['b', 'c']);
});

test('selectThreads is deterministic and never lets authors reply to themselves', () => {
  const primary = personas.map((p, i) => newComment({ parentId: null, author: p.name, personaId: p.id, isCreator: false, text: 't', likes: 10 - i, origin: 'primary' }));
  const s1 = selectThreads(primary, personas, 2, 2, 'seed');
  const s2 = selectThreads(primary, personas, 2, 2, 'seed');
  assert.deepEqual(s1, s2);
  assert.equal(s1.selected_primary_comments.length, 2);
  for (const id of s1.selected_primary_comments) {
    const author = primary.find((c) => c.id === id)!.personaId!;
    assert.ok(!s1.thread_personas[id].includes(author));
  }
});

test('compose builds a tree; replies and custom comments extend it', () => {
  const root = newComment({ parentId: null, author: 'A', personaId: 'a', isCreator: false, text: 'x', origin: 'primary' });
  const orphan = newComment({ parentId: 'missing', author: 'B', personaId: 'b', isCreator: false, text: 'y', origin: 'thread' });
  const reply = newComment({ parentId: root.id, author: 'B', personaId: 'b', isCreator: false, text: 'z', origin: 'thread' });
  let comments = composeComments([root], [orphan, reply]);
  assert.equal(comments.length, 2);
  assert.equal(threadRoot(comments, reply.id)!.id, root.id);
  const u = newComment({ parentId: root.id, author: 'me', personaId: null, isCreator: true, text: 'u', origin: 'creator_reply' });
  const g = newComment({ parentId: root.id, author: 'A', personaId: 'a', isCreator: false, text: 'g', origin: 'generated_reply' });
  comments = addReply(comments, u, g);
  const custom = newComment({ parentId: null, author: 'N', personaId: 'n', isCreator: false, text: 'n', origin: 'custom_persona' });
  comments = addTopLevel(comments, custom);
  assert.equal(comments[0].id, custom.id);
  assert.equal(comments.filter((c) => c.parentId === root.id).length, 3);
});
