// The five processes of the design. Each function is one process; each step is commented with
// the grammar step it implements. `report(stage, partial)` streams progress to the job.
import { callModel } from './llm.js';
import {
  SYSTEM, composeExpandPrompt, composePostPrompts, composeReplyPrompts,
  composeScenarioPrompt, composeModerationPrompt, composeMultiversePrompt,
} from './prompts.js';
import {
  personasSchema, postSchema, repliesSchema, alternativesSchema,
} from './schema.js';
import {
  cleanPersonas, cleanPost, validateReplies, composeConversation, branchConversation,
  samplePersonas, pick, ancestry, newId,
} from './tools.js';

// ---------- shared model steps ----------

/** [model expand]~ community_design -> personas */
export function expandPersonas(design) {
  return callModel({
    system: SYSTEM.expand,
    prompt: composeExpandPrompt(design),
    schema: personasSchema,
    validate: (raw) => cleanPersonas(raw, design.personaCount),
  });
}

/** [model generate]~ post_prompts -> posts (one call per prompt) */
async function generatePosts(postPrompts) {
  const settled = await Promise.allSettled(postPrompts.map((pp) => callModel({
    system: SYSTEM.post, prompt: pp.prompt, schema: postSchema,
    validate: (raw) => cleanPost(raw, pp.author),
  })));
  const posts = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
  if (!posts.length) throw settled[0].reason;
  return posts;
}

/** [model generate]~ reply_prompts -> replies (one call per post) */
async function generateReplies(replyPrompts, repliesPerPost) {
  const settled = await Promise.allSettled(replyPrompts.map((rp) => callModel({
    system: SYSTEM.reply, prompt: rp.prompt, schema: repliesSchema,
    validate: (raw) => validateReplies(raw, {
      allowedAuthors: rp.allowedAuthors, knownIds: [rp.postId], anchorId: rp.postId, max: repliesPerPost * 2,
    }),
  })));
  // A failed reply call leaves that post without replies rather than failing the whole run.
  return replyPrompts.map((rp, i) => ({ postId: rp.postId, replies: settled[i].status === 'fulfilled' ? settled[i].value : [] }));
}

/** posts + personas -> conversations (the shared generate-and-compose pipeline) */
async function simulateConversations(design, personas, report, label = '') {
  // [tool compose] post_prompts
  const postPrompts = composePostPrompts(design, personas, design.postCount, (ps, n) => pick(ps, n));
  report(`${label}writing ${postPrompts.length} posts`);
  // [model generate]~ posts
  const posts = await generatePosts(postPrompts);
  report(`${label}${posts.length} posts written; writing replies`, { posts });
  // [tool compose] reply_prompts
  const replyPrompts = composeReplyPrompts(design, posts, personas, design.repliesPerPost, (ps, n) => pick(ps, n));
  // [model generate]~ replies
  const replies = await generateReplies(replyPrompts, design.repliesPerPost);
  // [tool compose] conversations
  return posts.map((post) => composeConversation(post, replies.find((r) => r.postId === post.id).replies));
}

// ---------- Process 1: design -> personas -> posts -> replies -> conversations ----------
export async function process1(design, report) {
  report('expanding community design into personas');
  const personas = await expandPersonas(design);
  report(`${personas.length} personas created`, { personas });
  const conversations = await simulateConversations(design, personas, (s, p) => report(s, { personas, ...p }));
  report('done', { personas, conversations });
  return { personas, conversations };
}

// ---------- Process 2: what-if a responder replies to an utterance ----------
export async function process2({ design, conversation, utteranceId, responder, personas }, report) {
  const utterance = conversation.nodes.find((n) => n.id === utteranceId);
  if (!utterance) throw new Error('utterance not found in conversation');
  // [tool compose] scenario_prompt
  const prompt = composeScenarioPrompt(design, conversation, utterance, responder, personas);
  report('simulating what-if replies');
  // [model generate]~ scenario_replies
  const scenarioReplies = await callModel({
    system: SYSTEM.scenario, prompt, schema: repliesSchema,
    validate: (raw) => {
      const nodes = validateReplies(raw, {
        allowedAuthors: [responder.username, ...personas.map((p) => p.username), ...conversation.nodes.map((n) => n.author)],
        knownIds: conversation.nodes.map((n) => n.id), anchorId: utterance.id, kind: 'whatif',
      });
      if (nodes[0].author !== responder.username) throw new Error('first reply must be by the responder');
      return nodes;
    },
  });
  // [tool compose] whatif_conversation
  return branchConversation(conversation, utterance.id, scenarioReplies, { mode: 'append', label: `What if ${responder.username} replied` });
}

// ---------- Process 3: moderator comment on a troll reply ----------
export async function process3({ design, conversation, trollReplyId, moderatorComment, personas }, report) {
  const trollReply = conversation.nodes.find((n) => n.id === trollReplyId);
  if (!trollReply) throw new Error('reply not found in conversation');
  const moderatorNode = { id: newId('mod'), parentId: trollReply.id, author: 'moderator', text: moderatorComment, kind: 'moderator' };
  const withMod = { ...conversation, nodes: [...conversation.nodes, moderatorNode] };
  // [tool compose] moderation_prompt
  const prompt = composeModerationPrompt(design, withMod, trollReply, moderatorNode, personas);
  report('simulating reactions to the moderator');
  // [model generate]~ troll_responses
  const trollResponses = await callModel({
    system: SYSTEM.moderation, prompt, schema: repliesSchema,
    validate: (raw) => validateReplies(raw, {
      allowedAuthors: [...new Set([trollReply.author, ...personas.map((p) => p.username), ...conversation.nodes.map((n) => n.author)])].filter((a) => a !== 'moderator'),
      knownIds: withMod.nodes.map((n) => n.id), anchorId: moderatorNode.id, kind: 'moderated',
    }),
  });
  // [tool compose] moderated_conversation
  return branchConversation(conversation, trollReply.id, [moderatorNode, ...trollResponses], { mode: 'append', label: 'Moderated' });
}

// ---------- Process 4: multiverse of whole communities ----------
export async function process4({ design, personas, universes = 3 }, report) {
  const results = await Promise.all(Array.from({ length: universes }, async (_, u) => {
    // [tool select] sampled_personas
    const sampled = samplePersonas(personas, 0.7);
    // [tool compose] / [model generate]~ / [tool compose] / [model generate]~ / [tool compose]
    const conversations = await simulateConversations(design, sampled, (s) => report(s), `universe ${u + 1}: `);
    return { id: newId('u'), sampledPersonas: sampled, conversations };
  }));
  return results;
}

// ---------- Process 5: alternative continuations from an utterance ----------
export async function process5({ design, conversation, utteranceId, scenario, personas }, report) {
  const utterance = conversation.nodes.find((n) => n.id === utteranceId);
  if (!utterance) throw new Error('utterance not found in conversation');
  const pathNodes = ancestry(conversation, utteranceId);
  // [tool compose] multiverse_prompt
  const prompt = composeMultiversePrompt(design, pathNodes, utterance, scenario, personas);
  report(`generating ${scenario.alternatives} alternative continuations`);
  const authors = [...personas.map((p) => p.username), ...conversation.nodes.map((n) => n.author)];
  // [model generate]~ multiverse_replies
  const alternatives = await callModel({
    system: SYSTEM.multiverse, prompt, schema: alternativesSchema,
    validate: (raw) => {
      const alts = (raw?.alternatives || []).map((alt) => {
        try {
          return validateReplies(alt, { allowedAuthors: authors, knownIds: pathNodes.map((n) => n.id), anchorId: utterance.id, kind: 'alternative' });
        } catch { return null; }
      }).filter(Boolean);
      if (alts.length < 2) throw new Error('fewer than two valid alternatives');
      return alts.slice(0, scenario.alternatives);
    },
  });
  // [tool compose] alternative_conversations
  return alternatives.map((nodes, i) => branchConversation(conversation, utterance.id, nodes, { mode: 'replace', label: `Alternative ${i + 1}` }));
}
