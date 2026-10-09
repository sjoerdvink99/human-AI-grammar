// [tool compose] steps that build prompts. Each function uses only the representations in the
// state that precedes its model step in design.json.
import { pathTo } from './conversation.js';

export const SYSTEM_SIM = 'You simulate members of an online community for a community designer who is prototyping it. ' +
  'Write realistic, varied, in-character forum text. Members are fictional. Keep replies concise, like a real forum.';

export function designBlock(d) {
  return [
    `Community name: ${d.name}`,
    `Community goal: ${d.goal}`,
    `Community rules:\n${(d.rules || []).map((r, i) => `  ${i + 1}. ${r}`).join('\n') || '  (none)'}`,
  ].join('\n');
}

const personaLine = (p) => `- ${p.username}: ${p.description}`;

export function formatThread(nodes) {
  return nodes.map((n) => {
    const head = n.parentId == null ? `[POST by ${n.author}] ${n.title ? n.title + ' — ' : ''}` : `[${n.author}${n.kind === 'moderator' ? ' (moderator)' : ''}] `;
    return head + n.text;
  }).join('\n');
}

// P1 [model expand]~ — prompt for expanding seed personas into the member population.
export function composePersonaPrompt(d) {
  return `${designBlock(d)}

Seed personas written by the designer:
${(d.seedPersonas || []).map((s) => `- ${s}`).join('\n') || '- (none given)'}

Expand these seeds into ${d.numPersonas} distinct community members who would plausibly join this community.
Include members close to each seed persona, plus natural variations (newcomers, experts, lurkers who post rarely,
people who disagree, and a few who may not follow the rules well). Each description is 1-2 sentences in third person:
background, interests, and how they tend to behave in the community.

Return a JSON array: [{"username": "lowercase_handle", "description": "..."}]`;
}

// P1/P4 [tool compose] → post_prompts* (one prompt per post, each written from an author persona)
export function composePostPrompts(d, personas, numPosts, rand = Math.random) {
  const prompts = [];
  for (let i = 0; i < numPosts; i++) {
    const author = personas[Math.floor(rand() * personas.length)];
    prompts.push({
      author: author.username,
      prompt: `${designBlock(d)}

You are ${author.username}, a member of this community. ${author.description}

Write one new top-level post that ${author.username} would plausibly write in this community today.
Stay in character (tone, interests, and whether they respect the rules). Post #${i + 1}; make the topic different from a generic intro post.

Return JSON: {"title": "...", "body": "..."} (body under 120 words).`,
    });
  }
  return prompts;
}

// P1/P4 [tool compose] → reply_prompts* (one prompt per post thread with the participants who reply)
export function composeReplyPrompts(d, personas, posts, repliesPerPost, rand = Math.random) {
  return posts.map((post) => {
    const others = personas.filter((p) => p.username !== post.author);
    const shuffled = [...others].sort(() => rand() - 0.5);
    const participants = shuffled.slice(0, Math.max(2, Math.min(4, repliesPerPost)));
    const authorPersona = personas.find((p) => p.username === post.author);
    if (authorPersona) participants.push(authorPersona);
    return {
      postId: post.id,
      participants: participants.map((p) => p.username),
      prompt: `${designBlock(d)}

A top-level post in this community:
[POST by ${post.author}] ${post.title} — ${post.body}

Members who may reply (the original poster may also reply back):
${participants.map(personaLine).join('\n')}

Write the thread of ${repliesPerPost} successive replies that would follow. Replies may answer the post or an earlier reply.
Each member stays in character; conversations can agree, disagree, joke, or drift, as in a real forum.

Return a JSON array in order: [{"author": "<username from the list>", "text": "...", "replyTo": 0}]
where replyTo is 0 for the post or k for the k-th reply in your array (1-based, must be earlier than this reply).`,
    };
  });
}

export const RESPONDER_DEFAULTS = {
  troll: 'A troll who joins to provoke others: dismissive, sarcastic, inflammatory, and deliberately pushes against the community rules.',
  moderator: 'A community moderator who enforces the rules fairly, de-escalates, and models good behaviour.',
};

function responderText(r) {
  const desc = r.description || RESPONDER_DEFAULTS[r.type] || 'Another member of the community.';
  return `${r.username ? r.username : `a ${r.type || 'new'} participant (invent a fitting username)`}: ${desc}`;
}

// P2 / P5 [tool compose] → scenario_prompt / multiverse_prompt
export function composeScenarioPrompt(conversation, utteranceId, responder, variation = null) {
  const path = pathTo(conversation, utteranceId);
  const target = path[path.length - 1];
  const participants = [...new Set(conversation.nodes.map((n) => n.author))];
  const variationNote = variation
    ? `\nThis is alternative #${variation.index} of ${variation.of} (sample seed ${variation.seed}). Explore a plausibly different direction than the most likely one; outcomes may be better or worse.`
    : '';
  return `Conversation so far in this thread (oldest first):
${formatThread(path)}

What if the following participant now replies to the last message (by ${target.author})?
Responder — ${responderText(responder)}

Write that reply, then 1-2 follow-up replies showing how the people in the conversation (${participants.join(', ')}) react.${variationNote}

Return a JSON array in order: [{"author": "username", "text": "...", "replyTo": 0}]
where replyTo is 0 for the message by ${target.author} or k for the k-th reply in your array. The first item must be from the responder.`;
}

// P3 [tool compose] → moderation_prompt
export function composeModerationPrompt(whatifConversation, trollReplyId, moderatorComment, personas = []) {
  const path = pathTo(whatifConversation, trollReplyId);
  const target = path[path.length - 1];
  const persona = personas.find((p) => p.username === target.author);
  return `Conversation in an online community (oldest first):
${formatThread(path)}

A moderator now responds to the last message by ${target.author}:
[moderator] ${moderatorComment}

${target.author}${persona ? ` (${persona.description})` : ''} reads the moderator's comment.
Simulate how ${target.author} might realistically respond — e.g. apologize, comply, argue, or escalate — staying in character.
Optionally add one reply from another participant reacting.

Return a JSON array in order: [{"author": "username", "text": "...", "replyTo": 0}]
where replyTo is 0 for the moderator comment or k for the k-th reply in your array. The first item must be from ${target.author}.`;
}
