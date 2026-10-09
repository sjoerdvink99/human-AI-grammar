// Processes from design.json. Names follow the design's identifiers and operations.
import { callModelJSON } from './model.js';
import {
  SYSTEM_SIM, composePersonaPrompt, composePostPrompts, composeReplyPrompts,
  composeScenarioPrompt, composeModerationPrompt,
} from './prompts.js';
import { composeConversations, composeBranch, newId, pathTo } from './conversation.js';
import { validatePersonas, validatePost, validateReplies, validateDesign, validateResponder } from './validate.js';

// ---------- Process 1 ----------

// [model expand]~ community_design → personas*
export async function expandPersonas(design) {
  return callModelJSON(composePersonaPrompt(design), (v) => validatePersonas(v, 2).slice(0, design.numPersonas), { system: SYSTEM_SIM });
}

// [model generate]~ post_prompts* → posts*  (one call per prompt)
export async function generatePosts(postPrompts) {
  return Promise.all(postPrompts.map(async (pp) => {
    const post = await callModelJSON(pp.prompt, validatePost, { system: SYSTEM_SIM });
    return { id: newId('post'), author: pp.author, ...post };
  }));
}

// [model generate]~ reply_prompts* → replies* (grouped by post)
export async function generateReplies(replyPrompts) {
  const entries = await Promise.all(replyPrompts.map(async (rp) => {
    const replies = await callModelJSON(rp.prompt, (v) => validateReplies(v, { allowed: rp.participants }), { system: SYSTEM_SIM });
    return [rp.postId, replies];
  }));
  return Object.fromEntries(entries);
}

// Shared by P1 and P4: personas → post_prompts → posts → reply_prompts → replies → conversations
async function simulateConversations(design, personas, emit) {
  const postPrompts = composePostPrompts(design, personas, design.numPosts);           // [tool compose]
  emit({ stage: 'post_prompts', postPrompts });
  const posts = await generatePosts(postPrompts);                                       // [model generate]~
  emit({ stage: 'posts', posts });
  const replyPrompts = composeReplyPrompts(design, personas, posts, design.repliesPerPost); // [tool compose]
  emit({ stage: 'reply_prompts', replyPrompts });
  const replies = await generateReplies(replyPrompts);                                  // [model generate]~
  emit({ stage: 'replies' });
  return composeConversations(posts, replies);                                          // [tool compose]
}

export async function generateCommunity(rawDesign, emit = () => {}) {
  const design = validateDesign(rawDesign);
  emit({ stage: 'start', design });
  const personas = await expandPersonas(design);
  emit({ stage: 'personas', personas });
  const conversations = await simulateConversations(design, personas, emit);
  const community = { id: newId('u'), kind: 'original', design, personas, conversations, createdAt: Date.now() };
  emit({ stage: 'done', community });
  return community;
}

// ---------- Process 4 ----------

// [tool select] personas* → sampled_personas*
export function samplePersonas(personas, rand = Math.random) {
  const shuffled = [...personas].sort(() => rand() - 0.5);
  const k = Math.max(2, Math.ceil(personas.length * (0.5 + rand() * 0.3)));
  return shuffled.slice(0, Math.min(k, personas.length));
}

export async function generateCommunityAlternative(rawDesign, personas, emit = () => {}) {
  const design = validateDesign(rawDesign);
  const sampled = samplePersonas(validatePersonas(personas, 2));
  emit({ stage: 'sampled_personas', sampledPersonas: sampled });
  const conversations = await simulateConversations(design, sampled, emit);
  const community = { id: newId('u'), kind: 'alternative', design, personas: sampled, conversations, createdAt: Date.now() };
  emit({ stage: 'done', community });
  return community;
}

// ---------- Process 2 / 5 ----------

// [model generate]~ scenario_prompt → scenario_replies*
export async function generateScenarioReplies(prompt, responder) {
  return callModelJSON(prompt, (v) => validateReplies(v, { firstAuthor: responder.username || null }).slice(0, 4), { system: SYSTEM_SIM });
}

function withResponderName(responder) {
  if (responder.username) return responder;
  const base = { troll: 'troll', moderator: 'moderator', member: 'new_member', custom: 'visitor' }[responder.type];
  return { ...responder, username: `${base}_${Math.floor(Math.random() * 900 + 100)}` };
}

export async function whatIf(conversation, utteranceId, rawResponder) {
  const responder = withResponderName(validateResponder(rawResponder));
  const scenarioPrompt = composeScenarioPrompt(conversation, utteranceId, responder);   // [tool compose]
  const scenarioReplies = await generateScenarioReplies(scenarioPrompt, responder);     // [model generate]~
  const kind = responder.type === 'moderator' ? 'moderator' : 'whatif';
  const whatifConversation = composeBranch(conversation, utteranceId,                    // [tool compose]
    scenarioReplies.map((r, i) => ({ ...r, kind: i === 0 ? kind : 'whatif' })), 'whatif');
  return { scenarioPrompt, responder, whatifConversation };
}

// P5: repeated sampling with a variation seed (the CLI exposes no temperature setting).
export async function conversationAlternatives(conversation, utteranceId, rawResponder, k = 3) {
  const responder = withResponderName(validateResponder(rawResponder));
  const n = Math.min(6, Math.max(2, Number(k) || 3));
  const results = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const multiversePrompt = composeScenarioPrompt(conversation, utteranceId, responder,
      { index: i + 1, of: n, seed: Math.floor(Math.random() * 1e6) });
    const replies = await generateScenarioReplies(multiversePrompt, responder);
    return composeBranch(conversation, utteranceId, replies.map((r, j) => ({ ...r, kind: j === 0 && responder.type === 'moderator' ? 'moderator' : 'whatif' })), 'whatif');
  }));
  return { responder, alternativeConversations: results };
}

// ---------- Process 3 ----------

export async function moderate(whatifConversation, trollReplyId, moderatorComment, personas = []) {
  const comment = String(moderatorComment || '').trim();
  if (!comment) throw new Error('moderator comment is required');
  const target = pathTo(whatifConversation, trollReplyId).at(-1);
  const moderationPrompt = composeModerationPrompt(whatifConversation, trollReplyId, comment, personas); // [tool compose]
  const trollResponses = await callModelJSON(moderationPrompt,                                          // [model generate]~
    (v) => validateReplies(v, { firstAuthor: target.author }).slice(0, 3), { system: SYSTEM_SIM });
  const modNode = { id: newId('n'), parentId: trollReplyId, author: 'moderator', text: comment, kind: 'moderator' };
  const moderatedConversation = composeBranch(whatifConversation, trollReplyId, trollResponses, 'response', [modNode]); // [tool compose]
  return { moderationPrompt, moderatedConversation };
}
