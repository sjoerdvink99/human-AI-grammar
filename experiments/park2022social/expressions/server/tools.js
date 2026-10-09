// Deterministic tool steps: sampling, composing conversation graphs, branching, validation.
import crypto from 'node:crypto';

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(4).toString('hex')}`;

const normName = (s) => String(s ?? '').trim().replace(/^u\//i, '').replace(/^@/, '').toLowerCase();

/** [tool select] sampled_personas: a random subset of personas (Fisher–Yates, seedable). */
export function samplePersonas(personas, fraction = 0.7, rand = Math.random) {
  const copy = [...personas];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  const n = Math.max(2, Math.min(copy.length, Math.round(personas.length * fraction)));
  return copy.slice(0, n);
}

/** Pick `n` items at random (without replacement, unless n exceeds the pool). */
export function pick(items, n, rand = Math.random) {
  const out = [];
  let pool = [];
  while (out.length < n && items.length) {
    if (!pool.length) pool = samplePersonas(items, 1, rand);
    out.push(pool.pop());
  }
  return out;
}

/**
 * Validate model-generated replies against the allowed authors and known node ids.
 * Each reply: {author, replyTo, text}. replyTo is an existing node id or "new-N"
 * (the N-th reply in this same list, 1-based). Replies by unknown authors are dropped —
 * every reply must come from a community member (or the named responder).
 * Returns nodes {id, parentId, author, text, kind}.
 */
export function validateReplies(raw, { allowedAuthors, knownIds, anchorId, kind = 'reply', max = 20 }) {
  const list = Array.isArray(raw) ? raw : raw?.replies;
  if (!Array.isArray(list)) throw new Error('replies missing');
  const allowed = new Map(allowedAuthors.map((a) => [normName(a), a]));
  const known = new Set(knownIds);
  const created = [];
  const indexToId = new Map();
  list.slice(0, max).forEach((r, i) => {
    const author = allowed.get(normName(r?.author));
    const text = String(r?.text ?? '').trim();
    if (!author || !text) return;
    const id = newId('r');
    let parentId = anchorId;
    const target = String(r?.replyTo ?? '').trim();
    const m = /^new-(\d+)$/i.exec(target);
    if (m && indexToId.has(Number(m[1]))) parentId = indexToId.get(Number(m[1]));
    else if (known.has(target)) parentId = target;
    indexToId.set(i + 1, id);
    created.push({ id, parentId, author, text: text.slice(0, 3000), kind });
  });
  if (!created.length) throw new Error('model produced no valid replies');
  return created;
}

/** [tool compose] conversations: post + replies -> tree. */
export function composeConversation(post, replies) {
  return {
    id: newId('c'),
    nodes: [
      { id: post.id, parentId: null, author: post.author, title: post.title, text: post.body, kind: 'post' },
      ...replies,
    ],
  };
}

/** Path from root to nodeId (inclusive). */
export function ancestry(conversation, nodeId) {
  const byId = new Map(conversation.nodes.map((n) => [n.id, n]));
  const path = [];
  let cur = byId.get(nodeId);
  while (cur) { path.unshift(cur); cur = cur.parentId ? byId.get(cur.parentId) : null; }
  return path;
}

/**
 * [tool compose] branch: a copy of `conversation` with `newNodes` attached.
 * mode 'append' keeps all existing nodes; mode 'replace' keeps only the path to the
 * anchor (subsequent replies are replaced by the new continuation).
 */
export function branchConversation(conversation, anchorId, newNodes, { mode = 'append', label } = {}) {
  const base = mode === 'replace'
    ? ancestry(conversation, anchorId)
    : conversation.nodes;
  return {
    id: newId('c'),
    branchOf: conversation.id,
    anchorId,
    label,
    nodes: [...base.map((n) => ({ ...n, kind: n.kind })), ...newNodes],
  };
}

/** Text rendering of a conversation for prompts: indented, with node ids. */
export function conversationToText(conversation, { only } = {}) {
  const nodes = only ? only : conversation.nodes;
  const children = new Map();
  for (const n of nodes) {
    if (!children.has(n.parentId)) children.set(n.parentId, []);
    children.get(n.parentId).push(n);
  }
  const lines = [];
  const emit = (n, depth) => {
    const pad = '  '.repeat(depth);
    const head = n.kind === 'post'
      ? `[${n.id}] POST by ${n.author}: "${n.title}"`
      : `[${n.id}] ${n.author}${n.kind === 'moderator' ? ' (MODERATOR)' : ''}:`;
    lines.push(`${pad}${head}`);
    lines.push(`${pad}  ${String(n.text).replace(/\n/g, `\n${pad}  `)}`);
    for (const c of children.get(n.id) || []) emit(c, depth + 1);
  };
  const ids = new Set(nodes.map((n) => n.id));
  for (const r of nodes.filter((n) => !ids.has(n.parentId))) emit(r, 0);
  return lines.join('\n');
}

export function cleanPersonas(raw, count) {
  const list = Array.isArray(raw?.personas) ? raw.personas : [];
  const seen = new Set();
  const out = [];
  for (const p of list) {
    const username = String(p?.username ?? '').trim().replace(/^u\//i, '').replace(/\s+/g, '_').slice(0, 40);
    const description = String(p?.description ?? '').trim();
    if (!username || !description || seen.has(username.toLowerCase())) continue;
    seen.add(username.toLowerCase());
    out.push({ id: newId('m'), username, description });
  }
  if (out.length < Math.min(3, count)) throw new Error(`only ${out.length} valid personas`);
  return out.slice(0, count);
}

export function cleanPost(raw, author) {
  const title = String(raw?.title ?? '').trim().slice(0, 300);
  const body = String(raw?.body ?? '').trim().slice(0, 5000);
  if (!title) throw new Error('post has no title');
  return { id: newId('p'), author, title, body };
}
