import test from 'node:test';
import assert from 'node:assert/strict';
import {
  samplePersonas, pick, validateReplies, composeConversation, branchConversation, ancestry,
  conversationToText, cleanPersonas, cleanPost,
} from '../server/tools.js';
import { validateCommunityDesign, validateResponder, validateMultiverseScenario } from '../server/schema.js';
import { extractJson } from '../server/llm.js';
import { composePostPrompts, composeReplyPrompts } from '../server/prompts.js';

const personas = ['ann', 'bob', 'cat', 'dan', 'eve'].map((u) => ({ id: u, username: u, description: `${u} desc` }));
const design = validateCommunityDesign({ name: 'r/x', goal: 'g', rules: 'a\nb', seedMembers: '', personaCount: 5, postCount: 2, repliesPerPost: 3 });

test('community design validation enforces required fields and bounds', () => {
  assert.throws(() => validateCommunityDesign({ goal: 'g' }), /name/);
  const d = validateCommunityDesign({ name: 'n', goal: 'g', personaCount: 999, rules: ' a \n\n b' });
  assert.equal(d.personaCount, 30);
  assert.deepEqual(d.rules, ['a', 'b']);
  assert.throws(() => validateResponder({ username: 'x' }), /description/);
  assert.equal(validateMultiverseScenario({ alternatives: 1 }).alternatives, 2);
});

test('samplePersonas returns a subset without duplicates', () => {
  const s = samplePersonas(personas, 0.6);
  assert.equal(s.length, 3);
  assert.equal(new Set(s.map((p) => p.id)).size, 3);
  assert.equal(pick(personas, 7).length, 7);
});

test('validateReplies drops unknown authors and resolves parents', () => {
  const nodes = validateReplies({ replies: [
    { author: 'u/Ann', replyTo: 'p1', text: 'hi' },
    { author: 'mallory', replyTo: 'p1', text: 'not a member' },
    { author: 'bob', replyTo: 'new-1', text: 'reply to ann' },
    { author: 'cat', replyTo: 'nonsense', text: 'falls back to anchor' },
  ] }, { allowedAuthors: ['ann', 'bob', 'cat'], knownIds: ['p1'], anchorId: 'p1' });
  assert.equal(nodes.length, 3);
  assert.equal(nodes[0].author, 'ann');
  assert.equal(nodes[1].parentId, nodes[0].id);
  assert.equal(nodes[2].parentId, 'p1');
  assert.throws(() => validateReplies({ replies: [{ author: 'zed', replyTo: 'p1', text: 'x' }] }, { allowedAuthors: ['ann'], knownIds: ['p1'], anchorId: 'p1' }));
});

test('compose and branch conversations', () => {
  const post = cleanPost({ title: 'T', body: 'B' }, 'ann');
  const replies = validateReplies({ replies: [{ author: 'bob', replyTo: post.id, text: 'r1' }, { author: 'cat', replyTo: 'new-1', text: 'r2' }] },
    { allowedAuthors: ['bob', 'cat'], knownIds: [post.id], anchorId: post.id });
  const conv = composeConversation(post, replies);
  assert.equal(conv.nodes.length, 3);
  assert.deepEqual(ancestry(conv, replies[1].id).map((n) => n.author), ['ann', 'bob', 'cat']);
  const alt = branchConversation(conv, replies[0].id, [{ id: 'n1', parentId: replies[0].id, author: 'dan', text: 'x', kind: 'alternative' }], { mode: 'replace' });
  assert.deepEqual(alt.nodes.map((n) => n.author), ['ann', 'bob', 'dan']);
  const app = branchConversation(conv, replies[0].id, [{ id: 'n1', parentId: replies[0].id, author: 'dan', text: 'x', kind: 'whatif' }]);
  assert.equal(app.nodes.length, 4);
  const text = conversationToText(conv);
  assert.match(text, /POST by ann/);
  assert.match(text, /\n {4}\[r_/); // cat's reply nested two levels
});

test('cleanPersonas dedupes and requires enough members', () => {
  const out = cleanPersonas({ personas: [
    { username: 'a b', description: 'x' }, { username: 'A_B', description: 'dup' }, { username: 'c', description: 'y' }, { username: 'd', description: 'z' },
  ] }, 10);
  assert.deepEqual(out.map((p) => p.username), ['a_b', 'c', 'd']);
  assert.throws(() => cleanPersonas({ personas: [] }, 5));
});

test('prompt composition: one post prompt per author, reply pools exclude nobody unknown', () => {
  const pp = composePostPrompts(design, personas, 2, (ps, n) => ps.slice(0, n));
  assert.equal(pp.length, 2);
  assert.match(pp[0].prompt, /Community name: r\/x/);
  const posts = [cleanPost({ title: 't', body: 'b' }, 'ann')];
  const rp = composeReplyPrompts(design, posts, personas, 3, (ps, n) => ps.slice(0, n));
  assert.deepEqual(rp[0].allowedAuthors, ['bob', 'cat', 'dan', 'ann']);
});

test('extractJson handles fenced output', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Sure! {"a":[1]} done'), { a: [1] });
});
