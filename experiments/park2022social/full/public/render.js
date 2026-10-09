// [tool translate] steps: conversation graphs → forum views (community_view, whatif_view, moderated_view, alternative_views).

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}

const avatarColor = (name) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 45%)`;
};

const KIND_LABEL = { whatif: 'what-if', moderator: 'moderator', response: 'response to moderator' };

/**
 * renderConversation(conv, { actions(node) → Node[], highlight: Set<nodeId> })
 * Renders the tree with nested indentation; nodes added by a simulation get a coloured marker.
 */
export function renderConversation(conv, opts = {}) {
  const children = new Map();
  for (const n of conv.nodes) {
    const key = n.parentId ?? '__root';
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(n);
  }
  const renderNode = (n) => {
    const isPost = n.parentId == null;
    const box = el('div', { class: `utt ${isPost ? 'post' : 'reply'} kind-${n.kind || 'reply'}${opts.highlight?.has(n.id) ? ' selected' : ''}`, 'data-id': n.id },
      el('div', { class: 'utt-head' },
        el('span', { class: 'avatar', style: `background:${avatarColor(n.author)}` }, n.author[0]?.toUpperCase() || '?'),
        el('span', { class: 'author' }, n.author),
        KIND_LABEL[n.kind] && el('span', { class: `badge badge-${n.kind}` }, KIND_LABEL[n.kind]),
      ),
      isPost && n.title && el('div', { class: 'title' }, n.title),
      el('div', { class: 'text' }, n.text),
      opts.actions && el('div', { class: 'utt-actions' }, opts.actions(n)),
    );
    const kids = (children.get(n.id) || []).map(renderNode);
    return el('div', { class: 'node' }, box, kids.length ? el('div', { class: 'children' }, kids) : null);
  };
  return el('div', { class: 'thread' }, (children.get('__root') || []).map(renderNode));
}

// community_view: all conversations of one community universe.
export function renderCommunity(community, opts = {}) {
  return el('div', { class: 'community' },
    community.conversations.map((c) => renderConversation(c, { ...opts, actions: opts.actions && ((n) => opts.actions(c, n)) })));
}
