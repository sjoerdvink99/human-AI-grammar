// conversations (artifact graph): a tree per thread.
// { id, nodes: [{ id, parentId, author, title?, text, kind: 'post'|'reply'|'whatif'|'moderator'|'response' }] }
// The node with parentId === null is the top-level post.

let counter = 0;
export const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

export function pathTo(conversation, nodeId) {
  const byId = new Map(conversation.nodes.map((n) => [n.id, n]));
  const path = [];
  let cur = byId.get(nodeId);
  if (!cur) throw new Error(`utterance ${nodeId} not in conversation ${conversation.id}`);
  while (cur) { path.unshift(cur); cur = cur.parentId == null ? null : byId.get(cur.parentId); }
  return path;
}

/** Link a flat list of generated replies ({author,text,replyTo}) under anchorId. replyTo 0 = anchor, k = k-th reply. */
export function linkReplies(anchorId, replies, kind) {
  const ids = [];
  return replies.map((r, i) => {
    const id = newId('n');
    ids.push(id);
    const ref = Number.isInteger(r.replyTo) && r.replyTo >= 1 && r.replyTo <= i ? ids[r.replyTo - 1] : anchorId;
    return { id, parentId: ref, author: r.author, text: r.text, kind: r.kind || kind };
  });
}

// [tool compose] posts* + replies* → conversations*
export function composeConversations(posts, repliesByPost) {
  return posts.map((post) => {
    const root = { id: newId('p'), parentId: null, author: post.author, title: post.title, text: post.body, kind: 'post' };
    return { id: newId('c'), nodes: [root, ...linkReplies(root.id, repliesByPost[post.id] || [], 'reply')] };
  });
}

// [tool compose] conversation + new replies → whatif / moderated / alternative conversation.
// Keeps the path from the post to the anchor and appends the new branch (plus any extra nodes, e.g. the moderator comment).
export function composeBranch(conversation, anchorId, newReplies, kind, extraNodes = []) {
  const path = pathTo(conversation, anchorId).map((n) => ({ ...n }));
  const lastAnchor = extraNodes.length ? extraNodes[extraNodes.length - 1].id : anchorId;
  return {
    id: newId('c'),
    sourceId: conversation.id,
    anchorId,
    nodes: [...path, ...extraNodes, ...linkReplies(lastAnchor, newReplies, kind)],
  };
}
