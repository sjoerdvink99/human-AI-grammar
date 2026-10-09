// [tool compose] steps that build prompts. One prompt per model operation, built only from
// the representations in the state that precedes it.
import { conversationToText } from './tools.js';

export const SYSTEM = {
  expand: 'You are a social simulation engine that invents realistic, diverse members of an online community. Return only data in the requested JSON format.',
  post: 'You are a social simulation engine that writes realistic posts for an online community, in the voice of one specific member. Return only data in the requested JSON format.',
  reply: 'You are a social simulation engine that writes realistic threaded replies in an online community, each in the voice of the named member. Members behave like real people: some are helpful, some off-topic, some rude, depending on who they are. Return only data in the requested JSON format.',
  scenario: 'You are a social simulation engine that explores "what if" scenarios in an online community discussion. Return only data in the requested JSON format.',
  moderation: 'You are a social simulation engine that predicts how members of an online community react to a moderator intervention. Return only data in the requested JSON format.',
  multiverse: 'You are a social simulation engine that generates several different plausible continuations of the same online discussion. Return only data in the requested JSON format.',
};

export function designToText(design) {
  return [
    `Community name: ${design.name}`,
    `Goal / purpose: ${design.goal}`,
    design.rules.length ? `Rules:\n${design.rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}` : 'Rules: (none stated)',
  ].join('\n');
}

const personaLine = (p) => `- ${p.username}: ${p.description}`;

const REPLY_FORMAT = `Each reply has "author" (exactly one of the usernames listed), "replyTo" (the [id] of the post or reply it answers, or "new-N" to answer the N-th reply in your own list, counting from 1), and "text".`;

/** prompt for [model expand]~ community_design -> personas */
export function composeExpandPrompt(design) {
  return `${designToText(design)}

${design.seedMembers.length ? `The designer expects members like these:\n${design.seedMembers.map((s) => `- ${s}`).join('\n')}\n\nExpand these into` : 'Invent'} ${design.personaCount} distinct community members who might plausibly join this community. Include the expected kinds of members but also realistic others (newcomers, lurkers who sometimes post, skeptics, the occasional troublemaker). Each has a short unique reddit-style "username" (no spaces) and a one or two sentence "description" of who they are and how they tend to behave online.`;
}

/** [tool compose] post_prompts: one per posting persona */
export function composePostPrompts(design, personas, postCount, pickAuthors) {
  const authors = pickAuthors(personas, postCount);
  return authors.map((author) => ({
    author: author.username,
    prompt: `${designToText(design)}

You are writing as this community member:
${personaLine(author)}

Write one new post (a "title" and a "body" of 1-5 sentences) that this member would realistically make in this community. Stay in character; the post does not have to follow the rules if this member would not.`,
  }));
}

/** [tool compose] reply_prompts: one per post */
export function composeReplyPrompts(design, posts, personas, repliesPerPost, pickAuthors) {
  return posts.map((post) => {
    const repliers = pickAuthors(personas.filter((p) => p.username !== post.author), Math.min(repliesPerPost, Math.max(1, personas.length - 1)));
    const pool = [...repliers, personas.find((p) => p.username === post.author)].filter(Boolean);
    return {
      postId: post.id,
      allowedAuthors: pool.map((p) => p.username),
      prompt: `${designToText(design)}

A post in this community:
[${post.id}] POST by ${post.author}: "${post.title}"
  ${post.body}

Members who may reply:
${pool.map(personaLine).join('\n')}

Write about ${repliesPerPost} replies forming a realistic threaded discussion under this post. Replies may answer the post or one another; the original poster may reply back. ${REPLY_FORMAT}`,
    };
  });
}

/** [tool compose] scenario_prompt (process 2) */
export function composeScenarioPrompt(design, conversation, utterance, responder, personas) {
  const others = personas.filter((p) => conversation.nodes.some((n) => n.author === p.username));
  return `${designToText(design)}

Discussion so far:
${conversationToText(conversation)}

WHAT IF: a member named ${responder.username} — ${responder.description} — replies to [${utterance.id}] (by ${utterance.author}).

Members already in this discussion:
${others.map(personaLine).join('\n') || '(none)'}

Write ${responder.username}'s reply to [${utterance.id}] first (replyTo "${utterance.id}"), then ${responder.followUps} follow-up replies showing how the discussion members realistically react. Authors must be ${responder.username} or one of the members listed. ${REPLY_FORMAT}`;
}

/** [tool compose] moderation_prompt (process 3) */
export function composeModerationPrompt(design, conversation, trollReply, moderatorNode, personas) {
  const others = personas.filter((p) => conversation.nodes.some((n) => n.author === p.username));
  return `${designToText(design)}

Discussion so far (the moderator has just replied as [${moderatorNode.id}]):
${conversationToText(conversation)}

The moderator responded to [${trollReply.id}] by ${trollReply.author}.
Predict how ${trollReply.author} and the other members react to the moderator comment. Write 2-4 replies; the first must be by ${trollReply.author} replying to [${moderatorNode.id}].

Known members:
${others.map(personaLine).join('\n') || '(none)'}
${trollReply.author} (the member being moderated)

Authors must be ${trollReply.author} or one of the members listed. ${REPLY_FORMAT}`;
}

/** [tool compose] multiverse_prompt (process 5) */
export function composeMultiversePrompt(design, pathNodes, utterance, scenario, personas) {
  const present = new Set(pathNodes.map((n) => n.author));
  const cast = personas.filter((p) => present.has(p.username)).concat(personas.filter((p) => !present.has(p.username)).slice(0, 4));
  return `${designToText(design)}

Discussion up to the chosen point:
${conversationToText({ nodes: pathNodes })}

Generate ${scenario.alternatives} DIFFERENT plausible continuations of this discussion starting with replies to [${utterance.id}] by ${utterance.author}. Make the alternatives meaningfully different from each other (e.g. one where things go well, one where it escalates, one that drifts off-topic).${scenario.direction ? `\nDesigner's note on what to explore: ${scenario.direction}` : ''}

Each alternative has about ${scenario.repliesPerAlternative} replies; the first reply in each alternative answers [${utterance.id}].

Members who may take part:
${cast.map(personaLine).join('\n')}

${REPLY_FORMAT} ("new-N" refers to replies within the same alternative.)`;
}
