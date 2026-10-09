// Run with MODEL_PROVIDER=mock (npm test). Walks every process end-to-end through the HTTP API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../server/index.js';
import { extractJSON } from '../server/model.js';
import { validateDesign, validateReplies } from '../server/validate.js';
import { composeBranch, pathTo } from '../server/conversation.js';

let base;
before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`; });
after(() => server.close());

const design = { name: 'T', goal: 'Test goal', rules: ['be nice'], seedPersonas: ['a gardener'], numPersonas: 5, numPosts: 2, repliesPerPost: 2 };

async function stream(path, body) {
  const r = await fetch(base + path, { method: 'POST', body: JSON.stringify(body) });
  const events = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
  return events;
}
const post = async (path, body) => { const r = await fetch(base + path, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };

let community;
test('P1: community_design → personas → posts → replies → conversations', async () => {
  const ev = await stream('/api/community', { design });
  assert.deepEqual(ev.map((e) => e.stage), ['start', 'personas', 'post_prompts', 'posts', 'reply_prompts', 'replies', 'done']);
  community = ev.at(-1).community;
  assert.equal(community.personas.length, 5);
  assert.equal(community.conversations.length, 2);
  assert.ok(community.conversations[0].nodes.length >= 3);
});

test('P4: sampled personas → alternative community', async () => {
  const ev = await stream('/api/community/alternative', { design, personas: community.personas });
  assert.equal(ev[0].stage, 'sampled_personas');
  const alt = ev.at(-1).community;
  assert.equal(alt.kind, 'alternative');
  assert.ok(alt.personas.length <= community.personas.length);
});

let whatif;
test('P2: what-if responder → whatif_conversation', async () => {
  const conv = community.conversations[0];
  const utt = conv.nodes[1];
  const { status, data } = await post('/api/whatif', { conversation: conv, utteranceId: utt.id, responder: { type: 'troll' } });
  assert.equal(status, 200);
  whatif = data.whatifConversation;
  const added = whatif.nodes.filter((n) => n.kind === 'whatif');
  assert.ok(added.length >= 1);
  assert.equal(added[0].parentId, utt.id);
  assert.match(added[0].author, /^troll_/);
});

test('P3: moderator comment → moderated_conversation', async () => {
  const trollReply = whatif.nodes.find((n) => n.kind === 'whatif');
  const { data } = await post('/api/moderate', { whatifConversation: whatif, trollReplyId: trollReply.id, moderatorComment: 'Please be civil.' });
  const mod = data.moderatedConversation.nodes.find((n) => n.kind === 'moderator');
  assert.equal(mod.parentId, trollReply.id);
  const resp = data.moderatedConversation.nodes.filter((n) => n.kind === 'response');
  assert.equal(resp[0].author, trollReply.author);
  assert.equal(resp[0].parentId, mod.id);
});

test('P5: K alternative conversations', async () => {
  const conv = community.conversations[1];
  const { data } = await post('/api/alternatives', { conversation: conv, utteranceId: conv.nodes[0].id, responder: { type: 'moderator' }, k: 3 });
  assert.equal(data.alternativeConversations.length, 3);
});

test('validation rejects bad inputs', async () => {
  assert.throws(() => validateDesign({ name: 'x' }), /goal/);
  const { status } = await post('/api/whatif', { conversation: community.conversations[0], utteranceId: 'nope', responder: { type: 'troll' } });
  assert.equal(status, 400);
  assert.deepEqual(validateReplies([{ author: 'Zed X', text: 'hi', replyTo: 0 }], { allowed: ['a', 'b'] })[0].author, 'a');
  assert.deepEqual(extractJSON('Sure:\n```json\n[1,2]\n```'), [1, 2]);
});

test('composeBranch keeps path and links replies', () => {
  const conv = { id: 'c', nodes: [{ id: 'p', parentId: null, author: 'a', text: 'x' }, { id: 'r1', parentId: 'p', author: 'b', text: 'y' }, { id: 'r2', parentId: 'p', author: 'c', text: 'z' }] };
  const b = composeBranch(conv, 'r1', [{ author: 'd', text: '1', replyTo: 0 }, { author: 'e', text: '2', replyTo: 1 }], 'whatif');
  assert.deepEqual(pathTo(b, b.nodes.at(-1).id).map((n) => n.author), ['a', 'b', 'd', 'e']);
  assert.ok(!b.nodes.some((n) => n.id === 'r2'));
});
