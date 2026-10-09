// Frontend: renders every representation and hosts every human step of the design.
// Identifiers follow the design (community_design, conversations, utterance, responder, …).

const S = {
  data: null,          // server store: designs, rounds, whatifs, moderations, multiverses, alternatives
  roundId: null,       // which round's community_view is shown
  tab: 'community',
  utterance: null,     // utterance selection: { conversationId, nodeId }
  whatifId: null,      // active whatif_conversation
  trollReply: null,    // troll_reply selection: nodeId within the active whatif_conversation
  altId: null,         // active alternative set
  mvId: null,          // active multiverse
  busy: {},            // running jobs by kind
};

// ---------- helpers ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const $ = (sel) => document.querySelector(sel);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Keep half-typed form values across re-renders (forms are rebuilt on every render).
const drafts = {};
function persist(form, key) {
  const saved = drafts[key] || {};
  for (const el of form.elements) if (el.name && saved[el.name] !== undefined) el.value = saved[el.name];
  form.addEventListener('input', (e) => { if (e.target.name) (drafts[key] ||= {})[e.target.name] = e.target.value; });
  form.addEventListener('change', (e) => { if (e.target.name) (drafts[key] ||= {})[e.target.name] = e.target.value; });
  return form;
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

function setStatus(text, kind = 'info') {
  const el = $('#status');
  if (!text) { el.className = 'status hidden'; return; }
  el.className = `status ${kind}`;
  el.textContent = text;
}

/** Poll a background job (generative steps) until done; shows loading state. */
async function runJob(kind, label, start, onPartial) {
  S.busy[kind] = true;
  renderAll();
  try {
    const { jobId } = await start();
    for (;;) {
      const job = await api(`/api/jobs/${jobId}`);
      setStatus(`⏳ ${label}: ${job.stage}`, 'info');
      if (job.partial && onPartial) onPartial(job.partial);
      if (job.status === 'done') { setStatus(`✓ ${label} finished`, 'ok'); return job.result; }
      if (job.status === 'error') throw new Error(job.error);
      await sleep(1200);
    }
  } catch (e) {
    setStatus(`✗ ${label} failed: ${e.message}`, 'error');
    throw e;
  } finally {
    S.busy[kind] = false;
    await refresh();
  }
}

async function refresh() {
  S.data = await api('/api/state');
  renderAll();
}

const round = () => S.data?.rounds.find((r) => r.id === S.roundId);
const designOfRound = (r) => S.data.designs.find((d) => d.version === r.designVersion)?.design;
const personaOf = (r, username) => r?.personas.find((p) => p.username === username);

// ---------- [tool translate] conversation graph -> view ----------
/**
 * translateToView(conversation, opts) renders the conversation tree as a forum thread.
 * opts.selectedId highlights a node; opts.onSelect(node) makes nodes selectable;
 * nodes with kind whatif / moderator / moderated / alternative are marked as new.
 */
function translateToView(conversation, opts = {}) {
  const children = new Map();
  for (const n of conversation.nodes) {
    if (!children.has(n.parentId)) children.set(n.parentId, []);
    children.get(n.parentId).push(n);
  }
  const ids = new Set(conversation.nodes.map((n) => n.id));
  const renderNode = (n) => {
    const kids = children.get(n.id) || [];
    const selected = opts.selectedId === n.id;
    const persona = opts.round ? personaOf(opts.round, n.author) : null;
    const node = h('div', { class: `node kind-${n.kind}${selected ? ' selected' : ''}${opts.onSelect ? ' selectable' : ''}` },
      h('div', {
        class: 'node-body',
        title: opts.onSelect ? 'Click to select' : null,
        onClick: opts.onSelect ? (e) => { e.stopPropagation(); opts.onSelect(n); } : null,
      },
      h('div', { class: 'node-meta' },
        h('span', { class: 'author', title: persona?.description || '' }, n.kind === 'moderator' ? '🛡 moderator' : `u/${n.author}`),
        n.kind !== 'post' && n.kind !== 'reply' ? h('span', { class: `badge badge-${n.kind}` }, n.kind === 'whatif' ? 'what-if' : n.kind) : null),
      n.title ? h('div', { class: 'post-title' }, n.title) : null,
      h('div', { class: 'node-text' }, n.text)),
      kids.length ? h('div', { class: 'children' }, kids.map(renderNode)) : null);
    return node;
  };
  const roots = conversation.nodes.filter((n) => !ids.has(n.parentId));
  return h('article', { class: 'thread' },
    conversation.label ? h('div', { class: 'thread-label' }, conversation.label) : null,
    roots.map(renderNode));
}

/** Compact community view: post titles and reply counts. */
function compactCommunityView(conversations) {
  return h('ul', { class: 'compact' }, conversations.map((c) => {
    const post = c.nodes.find((n) => n.kind === 'post');
    return h('li', {}, h('strong', {}, post.title), h('span', { class: 'muted' }, ` — u/${post.author}, ${c.nodes.length - 1} replies`));
  }));
}

// ---------- sidebar ----------
function fillDesignForm(design) {
  const f = $('#design-form');
  f.name.value = design.name;
  f.goal.value = design.goal;
  f.rules.value = design.rules.join('\n');
  f.seedMembers.value = design.seedMembers.join('\n');
  f.personaCount.value = design.personaCount;
  f.postCount.value = design.postCount;
  f.repliesPerPost.value = design.repliesPerPost;
}
function readDesignForm() {
  const f = $('#design-form');
  return {
    name: f.name.value, goal: f.goal.value, rules: f.rules.value, seedMembers: f.seedMembers.value,
    personaCount: f.personaCount.value, postCount: f.postCount.value, repliesPerPost: f.repliesPerPost.value,
  };
}

function renderSidebar() {
  const rounds = S.data.rounds;
  $('#generate-btn').textContent = S.busy.process1 ? 'Generating…' : rounds.length ? 'Save changes & regenerate' : 'Generate community';
  $('#generate-btn').disabled = !!S.busy.process1;
  const list = $('#rounds');
  list.replaceChildren(...rounds.map((r, i) => h('li', {
    class: r.id === S.roundId ? 'active' : '',
    onClick: () => selectRound(r.id),
  }, h('strong', {}, `Round ${i + 1}`), ` · design v${r.designVersion} · `,
  r.status === 'done' ? `${r.conversations.length} thread${r.conversations.length === 1 ? "" : "s"}` : r.status)).reverse());
  if (!rounds.length) list.replaceChildren(h('li', { class: 'muted' }, 'No rounds yet.'));
  const r = round();
  $('#persona-count').textContent = r ? `(${r.personas.length})` : '';
  $('#personas').replaceChildren(...(r?.personas || []).map((p) => h('li', {}, h('strong', {}, `u/${p.username}`), h('div', {}, p.description))));
}

function selectRound(id) {
  S.roundId = id;
  S.utterance = null; S.whatifId = null; S.trollReply = null; S.altId = null; S.mvId = null;
  const r = round();
  if (r) fillDesignForm(designOfRound(r));
  renderAll();
}

// ---------- Process 1: community tab ----------
function selectionBar(r) {
  if (!S.utterance) return h('p', { class: 'hint-bar' }, 'Tip: click any post or reply to select it, then explore what-if replies or alternative continuations from that point.');
  const conv = r.conversations.find((c) => c.id === S.utterance.conversationId);
  const node = conv?.nodes.find((n) => n.id === S.utterance.nodeId);
  if (!node) return null;
  return h('div', { class: 'selection-bar' },
    h('span', {}, 'Selected: ', h('strong', {}, `u/${node.author}`), ` — “${node.text.slice(0, 90)}${node.text.length > 90 ? '…' : ''}”`),
    h('button', { onClick: () => switchTab('whatif') }, 'What if someone replied here…'),
    h('button', { onClick: () => switchTab('alternatives') }, 'Alternative continuations…'),
    h('button', { class: 'link', onClick: () => { S.utterance = null; renderAll(); } }, 'Clear'));
}

function renderCommunity(partial) {
  const el = $('#tab-community');
  const r = round();
  if (!r) {
    el.replaceChildren(h('div', { class: 'empty' }, h('h3', {}, 'Describe a community to simulate'),
      h('p', {}, 'Fill in the design on the left — name, goal, rules and the members you expect — and generate. The simulator invents members, has them write posts and reply to each other, and shows the result here. Edit the design and regenerate to compare rounds.')));
    return;
  }
  const design = designOfRound(r);
  const header = h('div', { class: 'community-header' },
    h('div', {}, h('h2', {}, design.name), h('p', { class: 'muted' }, design.goal),
      design.rules.length ? h('ol', { class: 'rules' }, design.rules.map((x) => h('li', {}, x))) : null),
    h('div', { class: 'header-actions' },
      h('button', {
        disabled: !!S.busy.process1,
        onClick: () => generateRound(design),
        title: 'Run the same design again (new round)',
      }, '↻ Regenerate')));
  if (r.status === 'running') {
    const p = partial || {};
    el.replaceChildren(header, h('div', { class: 'loading' }, h('div', { class: 'spinner' }), 'Simulating community…',
      p.personas ? h('p', {}, `${p.personas.length} members created.`) : null,
      p.posts ? h('ul', { class: 'compact' }, p.posts.map((x) => h('li', {}, h('strong', {}, x.title), h('span', { class: 'muted' }, ` — u/${x.author} (replies pending)`)))) : null));
    return;
  }
  if (r.status === 'error') {
    el.replaceChildren(header, h('p', { class: 'error' }, `Generation failed: ${r.error}`));
    return;
  }
  el.replaceChildren(header, selectionBar(r),
    h('div', { class: 'feed' }, r.conversations.map((c) => translateToView(c, {
      round: r,
      selectedId: S.utterance?.conversationId === c.id ? S.utterance.nodeId : null,
      onSelect: (n) => { S.utterance = { conversationId: c.id, nodeId: n.id }; renderAll(); },
    }))));
}

async function generateRound(design) {
  $('#design-error').textContent = '';
  try {
    await runJob('process1', 'Simulating community', async () => {
      const res = await api('/api/rounds', { design });
      S.roundId = res.roundId;
      S.utterance = null;
      await refresh();
      switchTab('community');
      return res;
    }, (partial) => renderCommunity(partial));
  } catch (e) {
    $('#design-error').textContent = e.message;
  }
}

// ---------- Process 2 + 3: what-if and moderation tab ----------
function selectedUtterance(r) {
  if (!S.utterance || !r) return null;
  const conversation = r.conversations.find((c) => c.id === S.utterance.conversationId);
  const node = conversation?.nodes.find((n) => n.id === S.utterance.nodeId);
  return node ? { conversation, node } : null;
}

function quote(node) {
  return h('blockquote', {}, h('strong', {}, `u/${node.author}: `), node.title ? `“${node.title}” ` : '', node.text);
}

function renderWhatif() {
  const el = $('#tab-whatif');
  const r = round();
  if (!r || r.status !== 'done') { el.replaceChildren(h('p', { class: 'muted' }, 'Generate a community first.')); return; }
  const sel = selectedUtterance(r);
  const parts = [];

  // [human specify] responder_1
  if (sel) {
    const form = h('form', { class: 'card form' },
      h('h3', {}, 'What if this member replied here?'),
      quote(sel.node),
      h('label', {}, 'Start from an existing member (optional)',
        h('select', {
          name: 'preset',
          onChange: (e) => {
            const p = personaOf(r, e.target.value);
            if (p) { form.username.value = p.username; form.description.value = p.description; }
          },
        }, h('option', { value: '' }, '— custom responder —'), r.personas.map((p) => h('option', { value: p.username }, p.username)))),
      h('label', {}, 'Username', h('input', { name: 'username', required: true, placeholder: 'e.g. angry_newcomer' })),
      h('label', {}, 'Who they are and how they behave', h('textarea', { name: 'description', rows: 2, required: true, placeholder: 'e.g. A troll who mocks beginners and derails threads' })),
      h('label', {}, 'Follow-up replies from others', h('input', { name: 'followUps', type: 'number', min: 0, max: 8, value: 3 })),
      h('button', { class: 'primary', disabled: !!S.busy.process2 }, S.busy.process2 ? 'Simulating…' : 'Simulate what-if'));
    persist(form, 'whatif');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const responder = { username: form.username.value, description: form.description.value, followUps: form.followUps.value };
      try {
        const result = await runJob('process2', 'What-if scenario', () => api('/api/whatifs', {
          roundId: r.id, conversationId: sel.conversation.id, utteranceId: sel.node.id, responder,
        }));
        S.whatifId = result.id; S.trollReply = null; renderAll();
      } catch { /* status bar shows the error */ }
    });
    parts.push(form);
  } else {
    parts.push(h('p', { class: 'hint-bar' }, 'Select a post or reply in the Community tab to set up a what-if scenario.'));
  }

  const whatifs = S.data.whatifs.filter((w) => w.roundId === r.id);
  if (whatifs.length) {
    parts.push(h('div', { class: 'chips' }, h('span', { class: 'muted' }, 'Scenarios: '), whatifs.map((w, i) => h('button', {
      class: `chip${w.id === S.whatifId ? ' active' : ''}`,
      onClick: () => { S.whatifId = w.id; S.trollReply = null; renderAll(); },
    }, `${i + 1}. u/${w.responder.username}`))));
  }
  const w = whatifs.find((x) => x.id === S.whatifId);
  if (w) {
    parts.push(h('h3', {}, `What if u/${w.responder.username} replied`),
      h('p', { class: 'muted' }, 'Click a reply in this scenario (for example a troll’s) to try a moderator intervention.'),
      translateToView(w.conversation, {
        round: r,
        selectedId: S.trollReply,
        onSelect: (n) => { if (n.kind !== 'post') { S.trollReply = n.id; renderAll(); } },
      }));
    parts.push(renderModeration(r, w));
  }
  el.replaceChildren(...parts);
}

function renderModeration(r, w) {
  const box = h('div', { class: 'moderation' });
  // [human select] troll_reply + [human specify] moderator_comment
  const troll = w.conversation.nodes.find((n) => n.id === S.trollReply);
  if (troll) {
    const form = h('form', { class: 'card form' },
      h('h3', {}, '🛡 Moderate this reply'),
      quote(troll),
      h('label', {}, 'Moderator comment', h('textarea', { name: 'comment', rows: 3, required: true, placeholder: 'e.g. Please keep it civil — rule 2. Next time this gets removed.' })),
      h('button', { class: 'primary', disabled: !!S.busy.process3 }, S.busy.process3 ? 'Simulating…' : 'Simulate reactions'));
    persist(form, `moderation-${w.id}`);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await runJob('process3', 'Moderation', () => api('/api/moderations', { whatifId: w.id, trollReplyId: troll.id, moderatorComment: form.comment.value }));
      } catch { /* shown in status */ }
    });
    box.append(form);
  }
  const mods = S.data.moderations.filter((m) => m.whatifId === w.id);
  for (const m of mods.slice().reverse()) {
    box.append(h('h3', {}, 'Moderated outcome'), h('p', { class: 'muted' }, `Moderator: “${m.moderatorComment}”`),
      translateToView(m.conversation, { round: r, selectedId: m.trollReplyId }));
  }
  return box;
}

// ---------- Process 5: alternatives tab ----------
function renderAlternatives() {
  const el = $('#tab-alternatives');
  const r = round();
  if (!r || r.status !== 'done') { el.replaceChildren(h('p', { class: 'muted' }, 'Generate a community first.')); return; }
  const sel = selectedUtterance(r);
  const parts = [];
  if (sel) {
    // [human specify] multiverse_scenario_1
    const form = h('form', { class: 'card form' },
      h('h3', {}, 'Alternative continuations from here'),
      quote(sel.node),
      h('div', { class: 'row3' },
        h('label', {}, 'Alternatives', h('input', { name: 'alternatives', type: 'number', min: 2, max: 5, value: 3 })),
        h('label', {}, 'Replies each', h('input', { name: 'repliesPerAlternative', type: 'number', min: 1, max: 8, value: 3 }))),
      h('label', {}, 'What to explore (optional)', h('input', { name: 'direction', placeholder: 'e.g. how newcomers react if someone is sarcastic' })),
      h('button', { class: 'primary', disabled: !!S.busy.process5 }, S.busy.process5 ? 'Generating…' : 'Generate alternatives'));
    persist(form, 'alternatives');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const scenario = { alternatives: form.alternatives.value, repliesPerAlternative: form.repliesPerAlternative.value, direction: form.direction.value };
      try {
        const result = await runJob('process5', 'Alternatives', () => api('/api/alternatives', {
          roundId: r.id, conversationId: sel.conversation.id, utteranceId: sel.node.id, scenario,
        }));
        S.altId = result.id; renderAll();
      } catch { /* status */ }
    });
    parts.push(form);
  } else {
    parts.push(h('p', { class: 'hint-bar' }, 'Select a post or reply in the Community tab to generate alternative continuations from it.'));
  }
  const alts = S.data.alternatives.filter((a) => a.roundId === r.id);
  if (alts.length) {
    parts.push(h('div', { class: 'chips' }, h('span', { class: 'muted' }, 'Sets: '), alts.map((a, i) => h('button', {
      class: `chip${a.id === S.altId ? ' active' : ''}`, onClick: () => { S.altId = a.id; renderAll(); },
    }, `${i + 1}. ${a.conversations.length} alternatives${a.scenario.direction ? ` — ${a.scenario.direction.slice(0, 30)}` : ''}`))));
  }
  const a = alts.find((x) => x.id === S.altId);
  if (a) {
    // Shared context (path to the utterance) once, then each alternative's divergent replies side by side.
    const shared = a.conversations[0].nodes.filter((n) => n.kind !== 'alternative');
    parts.push(h('details', { class: 'shared', open: true }, h('summary', {}, 'Shared thread up to the chosen point'),
      translateToView({ nodes: shared }, { round: r, selectedId: a.utteranceId })));
    parts.push(h('div', { class: 'columns' }, a.conversations.map((c) => h('div', { class: 'column' },
      translateToView({ label: c.label, nodes: c.nodes.filter((n) => n.kind === 'alternative') }, { round: r })))));
  }
  el.replaceChildren(...parts);
}

// ---------- Process 4: multiverse tab ----------
function renderMultiverse() {
  const el = $('#tab-multiverse');
  const r = round();
  if (!r || r.status !== 'done') { el.replaceChildren(h('p', { class: 'muted' }, 'Generate a community first.')); return; }
  const count = h('select', { name: 'universes' }, [2, 3, 4].map((n) => h('option', { value: n, selected: n === 3 }, n)));
  const parts = [h('div', { class: 'card form inline' },
    h('p', {}, 'Re-run this community with a random ~70% of its members in each universe, to see which outcomes are robust and which depend on who shows up.'),
    h('label', {}, 'Universes ', count),
    h('button', {
      class: 'primary',
      disabled: !!S.busy.process4,
      onClick: async () => {
        try {
          const result = await runJob('process4', 'Multiverse', () => api('/api/multiverses', { roundId: r.id, universes: Number(count.value) }));
          S.mvId = result.id; renderAll();
        } catch { /* status */ }
      },
    }, S.busy.process4 ? 'Simulating…' : 'Generate multiverse'))];

  const mvs = S.data.multiverses.filter((m) => m.roundId === r.id);
  if (mvs.length) {
    parts.push(h('div', { class: 'chips' }, h('span', { class: 'muted' }, 'Runs: '), mvs.map((m, i) => h('button', {
      class: `chip${m.id === S.mvId ? ' active' : ''}`, onClick: () => { S.mvId = m.id; renderAll(); },
    }, `${i + 1}. ${m.universes.length} universes`))));
  }
  const mv = mvs.find((m) => m.id === S.mvId);
  if (mv) {
    // community_view_1 alongside community_views_1*; [human select] picks one
    parts.push(h('div', { class: 'columns' },
      h('div', { class: 'column universe current' }, h('h4', {}, 'Current round'), h('p', { class: 'muted' }, `${r.personas.length} members`), compactCommunityView(r.conversations)),
      mv.universes.map((u, i) => h('div', {
        class: `column universe selectable${mv.selectedIndex === i ? ' selected' : ''}`,
        onClick: async () => { await api(`/api/multiverses/${mv.id}/select`, { index: i }); await refresh(); },
      }, h('h4', {}, `Universe ${i + 1}`),
      h('p', { class: 'muted', title: u.sampledPersonas.map((p) => p.username).join(', ') }, `${u.sampledPersonas.length} of ${r.personas.length} members`),
      compactCommunityView(u.conversations)))));
    if (mv.selectedIndex !== null && mv.universes[mv.selectedIndex]) {
      const u = mv.universes[mv.selectedIndex];
      parts.push(h('h3', {}, `Universe ${mv.selectedIndex + 1}`),
        h('p', { class: 'muted' }, `Members present: ${u.sampledPersonas.map((p) => `u/${p.username}`).join(', ')}`),
        h('div', { class: 'feed' }, u.conversations.map((c) => translateToView(c, { round: r }))));
    } else {
      parts.push(h('p', { class: 'hint-bar' }, 'Click a universe to open it.'));
    }
  }
  el.replaceChildren(...parts);
}

// ---------- shell ----------
function switchTab(tab) {
  S.tab = tab;
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('active', b.dataset.tab === tab);
  for (const t of ['community', 'whatif', 'alternatives', 'multiverse']) $(`#tab-${t}`).classList.toggle('hidden', t !== tab);
  renderAll();
}

function renderAll() {
  if (!S.data) return;
  renderSidebar();
  // Only re-render the visible tab so half-filled forms on other tabs are not disturbed needlessly.
  ({ community: renderCommunity, whatif: renderWhatif, alternatives: renderAlternatives, multiverse: renderMultiverse })[S.tab]();
}

$('#tabs').addEventListener('click', (e) => { if (e.target.dataset.tab) switchTab(e.target.dataset.tab); });
$('#design-form').addEventListener('submit', (e) => { e.preventDefault(); generateRound(readDesignForm()); });

(async function init() {
  S.data = await api('/api/state');
  $('#model-info').textContent = `model: ${S.data.model.provider} / ${S.data.model.model}`;
  const last = S.data.rounds.at(-1);
  if (last) selectRound(last.id);
  else {
    fillDesignForm({
      name: 'r/FirstTimeGardeners',
      goal: 'A friendly place for people growing their first garden to ask beginner questions and share progress.',
      rules: ['Be kind — everyone starts somewhere', 'No selling or self-promotion', 'Include your region/climate when asking for advice'],
      seedMembers: ['Apartment dwellers with balcony container gardens', 'Retired hobbyists who love giving advice', 'Parents gardening with their kids'],
      personaCount: 10, postCount: 4, repliesPerPost: 4,
    });
    renderAll();
  }
}());
