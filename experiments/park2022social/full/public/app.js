import { el, renderConversation, renderCommunity } from './render.js';

// ---------------- application state (persisted to localStorage) ----------------
// revisions[i] = { id, design (community_design), communities: [community (original + alternatives)] }
// community = { id, kind, design, personas, conversations }
const STORE = 'simonline-state-v1';
const DEFAULT_DESIGN = {
  name: 'Urban Gardeners',
  goal: 'A friendly place for people growing food on balconies, rooftops and community plots in cities to swap advice, show progress and organise seed swaps.',
  rules: 'Be kind and assume good intent\nNo selling or advertising\nStay on topic: urban growing\nCredit photos and sources',
  seedPersonas: 'A retired teacher with 20 years of allotment experience\nA college student trying to grow herbs on a tiny dorm windowsill\nA community organiser running a neighbourhood plot',
  numPersonas: 10, numPosts: 4, repliesPerPost: 4,
};

let state = load() || {
  design: DEFAULT_DESIGN,
  revisions: [],
  activeRevision: -1,
  activeCommunity: null,
  whatifs: [],      // P2/P3: { id, communityId, conversationId, utteranceId, responder, whatifConversation, moderations: [] }
  multiverses: [],  // P5: { id, communityId, conversationId, utteranceId, responder, alternativeConversations }
};
let ui = { busy: null, progress: [], panel: null, error: null, pending: null };

function load() { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } }
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }

const revision = () => state.revisions[state.activeRevision];
const community = () => revision()?.communities.find((c) => c.id === state.activeCommunity) || revision()?.communities[0];
const findConversation = (comm, id) => comm?.conversations.find((c) => c.id === id);

// ---------------- API ----------------
async function postJSON(url, payload) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}

async function postStream(url, payload, onEvent) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', final = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const ev = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (ev.stage === 'error') throw new Error(ev.error);
      if (ev.stage === 'done') final = ev.community;
      onEvent(ev);
    }
  }
  if (!final) throw new Error('generation ended without a result');
  return final;
}

async function run(label, fn) {
  ui.busy = label; ui.error = null; ui.progress = []; render();
  try { await fn(); } catch (e) { ui.error = `${label} failed: ${e.message}`; }
  ui.busy = null; ui.pending = null; save(); render();
}

const STAGE_TEXT = {
  start: 'Validated community design', personas: 'Expanded personas', sampled_personas: 'Sampled a different set of personas',
  post_prompts: 'Composed post prompts', posts: 'Generated top-level posts', reply_prompts: 'Composed reply prompts', replies: 'Generated replies', done: 'Composed conversations',
};
const onProgress = (ev) => { ui.progress.push(STAGE_TEXT[ev.stage] || ev.stage); if (ev.stage === 'personas' || ev.stage === 'sampled_personas') ui.pending = ev.personas || ev.sampledPersonas; render(); };

// ---------------- Process 1: generate / revise community (loop via [human modify]) ----------------
function readDesignForm() {
  const f = document.getElementById('design-form');
  const fd = new FormData(f);
  return Object.fromEntries([...fd.entries()]);
}
function generateCommunity() {
  const design = readDesignForm();
  state.design = design;
  const toApi = { ...design, rules: design.rules.split('\n'), seedPersonas: design.seedPersonas.split('\n') };
  run('Generating community', async () => {
    const comm = await postStream('/api/community', { design: toApi }, onProgress);
    state.revisions.push({ id: comm.id, design: { ...design }, createdAt: Date.now(), communities: [comm] });
    state.activeRevision = state.revisions.length - 1;
    state.activeCommunity = comm.id;
    ui.panel = null;
  });
}

// ---------------- Process 4: community alternatives ----------------
function generateAlternativeCommunity() {
  const rev = revision();
  const original = rev.communities[0];
  run('Generating alternative community', async () => {
    const comm = await postStream('/api/community/alternative', { design: original.design, personas: original.personas }, onProgress);
    rev.communities.push(comm);
    state.activeCommunity = comm.id; // [human select] can switch tabs afterwards
  });
}

// ---------------- Process 2 / 5: utterance selection + responder ----------------
function openPanel(mode, conv, node) {
  // [human select] conversations* → conversation + utterance
  ui.panel = { mode, communityId: community().id, conversationId: conv.id, utteranceId: node.id, responderType: 'troll', k: 3 };
  render();
}

function readResponder() {
  const f = document.getElementById('responder-form');
  const fd = new FormData(f);
  const type = fd.get('type');
  const r = { type, description: fd.get('description') || '' };
  if (type === 'member') {
    const p = community().personas.find((x) => x.username === fd.get('member'));
    if (p) { r.username = p.username; r.description = r.description || p.description; }
  } else if (fd.get('username')) r.username = fd.get('username');
  return { responder: r, k: Number(fd.get('k') || 3) };
}

function submitWhatIf(rerun) {
  const p = ui.panel;
  const comm = community();
  const conv = findConversation(comm, p.conversationId);
  const { responder } = rerun ? { responder: rerun.responder } : readResponder();
  run('Simulating what-if', async () => {
    const out = await postJSON('/api/whatif', { conversation: conv, utteranceId: p.utteranceId, responder });
    state.whatifs.unshift({ id: out.whatifConversation.id, communityId: comm.id, conversationId: conv.id, utteranceId: p.utteranceId,
      responder: out.responder, whatifConversation: out.whatifConversation, moderations: [] });
  });
}

function submitMultiverse() {
  const p = ui.panel;
  const comm = community();
  const conv = findConversation(comm, p.conversationId);
  const { responder, k } = readResponder();
  run(`Sampling ${k} alternative continuations`, async () => {
    const out = await postJSON('/api/alternatives', { conversation: conv, utteranceId: p.utteranceId, responder, k });
    state.multiverses.unshift({ id: out.alternativeConversations[0].id, communityId: comm.id, conversationId: conv.id, utteranceId: p.utteranceId,
      responder: out.responder, alternativeConversations: out.alternativeConversations });
  });
}

// ---------------- Process 3: moderator intervention ----------------
function submitModeration(whatif, trollReplyId, comment) {
  const personas = state.revisions.flatMap((r) => r.communities).find((c) => c.id === whatif.communityId)?.personas || [];
  run('Simulating moderator intervention', async () => {
    const out = await postJSON('/api/moderate', { whatifConversation: whatif.whatifConversation, trollReplyId, moderatorComment: comment, personas });
    whatif.moderations.unshift({ id: out.moderatedConversation.id, trollReplyId, comment, moderatedConversation: out.moderatedConversation });
    ui.moderating = null;
  });
}

// ---------------- views ----------------
function designForm() {
  const d = state.design;
  const field = (label, input) => el('label', {}, el('span', {}, label), input);
  return el('form', { id: 'design-form', class: 'card', onsubmit: (e) => { e.preventDefault(); generateCommunity(); } },
    el('h2', {}, 'Community design'),
    field('Name', el('input', { name: 'name', value: d.name })),
    field('Goal', Object.assign(el('textarea', { name: 'goal', rows: 3, required: true }), { value: d.goal })),
    field('Rules (one per line)', Object.assign(el('textarea', { name: 'rules', rows: 4 }), { value: d.rules })),
    field('Seed personas (one per line)', Object.assign(el('textarea', { name: 'seedPersonas', rows: 4 }), { value: d.seedPersonas })),
    el('div', { class: 'row3' },
      field('Members', el('input', { name: 'numPersonas', type: 'number', min: 2, max: 40, value: d.numPersonas })),
      field('Posts', el('input', { name: 'numPosts', type: 'number', min: 1, max: 12, value: d.numPosts })),
      field('Replies/post', el('input', { name: 'repliesPerPost', type: 'number', min: 1, max: 10, value: d.repliesPerPost })),
    ),
    el('button', { type: 'submit', class: 'primary', disabled: !!ui.busy }, state.revisions.length ? 'Regenerate with revised design' : 'Generate community'),
    state.revisions.length > 1 && el('label', {}, el('span', {}, 'Design revisions'),
      el('select', { onchange: (e) => { state.activeRevision = Number(e.target.value); const r = revision(); state.design = { ...r.design }; state.activeCommunity = r.communities[0].id; ui.panel = null; save(); render({ keepForm: false }); } },
        state.revisions.map((r, i) => el('option', { value: i, selected: i === state.activeRevision ? '' : null },
          `Revision ${i + 1} — ${new Date(r.createdAt).toLocaleTimeString()}`)))),
  );
}

function personasCard() {
  const comm = community();
  const list = ui.pending || comm?.personas;
  if (!list) return null;
  return el('div', { class: 'card personas' },
    el('h2', {}, `Members (${list.length})`, comm?.kind === 'alternative' && !ui.pending ? el('small', {}, ' sampled for this universe') : null),
    el('ul', {}, list.map((p) => el('li', {}, el('b', {}, p.username), ' — ', p.description))));
}

function communityTabs() {
  const rev = revision();
  if (!rev) return null;
  return el('div', { class: 'tabs' },
    rev.communities.map((c, i) => el('button', {
      class: `tab${community()?.id === c.id ? ' active' : ''}`,
      onclick: () => { state.activeCommunity = c.id; ui.panel = null; save(); render(); }, // [human select] community_views* → selected
    }, i === 0 ? 'Original' : `Alternative ${i}`)),
    el('button', { class: 'tab add', disabled: !!ui.busy, onclick: generateAlternativeCommunity, title: 'Same design, different personas sampled' }, '+ Alternative community'),
  );
}

function mainView() {
  const comm = community();
  if (!comm) {
    return el('div', { class: 'empty' }, ui.busy ? 'Generating…' : 'Describe your community on the left and generate it to see simulated members, posts, and conversations.');
  }
  const sel = ui.panel ? new Set([ui.panel.utteranceId]) : null;
  return el('div', {},
    el('h1', {}, comm.design.name, el('small', {}, ` · ${comm.personas.length} members · ${comm.conversations.length} threads`)),
    renderCommunity(comm, {
      highlight: sel,
      actions: (conv, node) => [
        el('button', { class: 'link', disabled: !!ui.busy, onclick: () => openPanel('whatif', conv, node) }, 'What if…'),
        el('button', { class: 'link', disabled: !!ui.busy, onclick: () => openPanel('multiverse', conv, node) }, 'Multiverse'),
      ],
    }));
}

function responderForm() {
  const p = ui.panel;
  const comm = community();
  const t = p.responderType;
  const set = (k, v) => { p[k] = v; render(); };
  const types = [['troll', 'Troll'], ['member', 'Another member'], ['moderator', 'Moderator'], ['custom', 'Custom']];
  const defaultDesc = { troll: 'A troll who joins to provoke others: dismissive, sarcastic, inflammatory, and deliberately pushes against the community rules.',
    moderator: 'A community moderator who enforces the rules fairly, de-escalates, and models good behaviour.', member: '', custom: '' };
  return el('form', { id: 'responder-form', class: 'card', onsubmit: (e) => { e.preventDefault(); p.mode === 'whatif' ? submitWhatIf() : submitMultiverse(); } },
    el('h3', {}, 'Who responds?'),
    el('input', { type: 'hidden', name: 'type', value: t }),
    el('div', { class: 'seg' }, types.map(([v, l]) => el('button', { type: 'button', class: v === t ? 'on' : '', onclick: () => set('responderType', v) }, l))),
    t === 'member' && el('label', {}, el('span', {}, 'Member'),
      el('select', { name: 'member' }, comm.personas.map((x) => el('option', { value: x.username }, x.username)))),
    (t === 'custom' || t === 'troll' || t === 'moderator') && el('label', {}, el('span', {}, 'Username (optional)'), el('input', { name: 'username', placeholder: 'auto' })),
    el('label', {}, el('span', {}, t === 'member' ? 'Extra description (optional)' : 'Responder persona'),
      Object.assign(el('textarea', { name: 'description', rows: 3, required: t === 'custom' }), { value: defaultDesc[t] })),
    p.mode === 'multiverse' && el('label', {}, el('span', {}, 'Number of alternatives'), el('input', { name: 'k', type: 'number', min: 2, max: 6, value: p.k })),
    el('button', { class: 'primary', disabled: !!ui.busy }, p.mode === 'whatif' ? 'Simulate what-if' : 'Generate alternatives'),
  );
}

function whatifCard(w) {
  const mod = ui.moderating;
  return el('div', { class: 'card result' },
    el('div', { class: 'result-head' },
      el('b', {}, `What if ${w.responder.username} (${w.responder.type}) replied`),
      el('button', { class: 'link', disabled: !!ui.busy, onclick: () => { ui.panel = { ...ui.panel, conversationId: w.conversationId, utteranceId: w.utteranceId }; submitWhatIf(w); } }, 'Regenerate'),
      el('button', { class: 'link', onclick: () => { state.whatifs = state.whatifs.filter((x) => x !== w); save(); render(); } }, 'Discard')),
    renderConversation(w.whatifConversation, {
      highlight: mod?.whatifId === w.id ? new Set([mod.nodeId]) : null,
      actions: (n) => (n.kind === 'whatif' || n.kind === 'response')
        ? [el('button', { class: 'link', disabled: !!ui.busy, onclick: () => { ui.moderating = { whatifId: w.id, nodeId: n.id }; render(); } }, 'Moderate this reply')] : [],
    }),
    mod?.whatifId === w.id && el('form', { class: 'moderate', onsubmit: (e) => { e.preventDefault(); submitModeration(w, mod.nodeId, new FormData(e.target).get('comment')); } },
      el('label', {}, el('span', {}, 'Moderator comment'), el('textarea', { name: 'comment', rows: 3, required: true, placeholder: 'e.g. Please keep it civil — personal attacks break rule 1.' })),
      el('div', {}, el('button', { class: 'primary', disabled: !!ui.busy }, 'Simulate response'), el('button', { type: 'button', class: 'link', onclick: () => { ui.moderating = null; render(); } }, 'Cancel'))),
    w.moderations.map((m) => el('div', { class: 'moderated' }, el('div', { class: 'sub' }, 'After moderator intervention'), renderConversation(m.moderatedConversation, { highlight: new Set([m.trollReplyId]) }))),
  );
}

function multiverseCard(m) {
  return el('div', { class: 'card result' },
    el('div', { class: 'result-head' }, el('b', {}, `${m.alternativeConversations.length} alternatives: ${m.responder.username} (${m.responder.type})`),
      el('button', { class: 'link', onclick: () => { state.multiverses = state.multiverses.filter((x) => x !== m); save(); render(); } }, 'Discard')),
    el('div', { class: 'columns' }, m.alternativeConversations.map((c, i) => el('div', { class: 'col' }, el('div', { class: 'sub' }, `Alternative ${i + 1}`), renderConversation(c)))),
  );
}

function sidePanel() {
  const p = ui.panel;
  if (!p) {
    const comm = community();
    const ws = state.whatifs.filter((w) => w.communityId === comm?.id);
    const ms = state.multiverses.filter((m) => m.communityId === comm?.id);
    return el('div', {}, el('h2', {}, 'Simulations'),
      !ws.length && !ms.length && el('p', { class: 'muted' }, 'Pick “What if…” or “Multiverse” on any post or reply.'),
      ws.map(whatifCard), ms.map(multiverseCard));
  }
  const relevantW = state.whatifs.filter((w) => w.conversationId === p.conversationId && w.utteranceId === p.utteranceId);
  const relevantM = state.multiverses.filter((m) => m.conversationId === p.conversationId && m.utteranceId === p.utteranceId);
  return el('div', {},
    el('div', { class: 'panel-head' }, el('h2', {}, p.mode === 'whatif' ? 'What if…' : 'Multiverse'),
      el('button', { class: 'link', onclick: () => { ui.panel = null; render(); } }, 'Close')),
    responderForm(),
    p.mode === 'whatif' ? relevantW.map(whatifCard) : relevantM.map(multiverseCard),
  );
}

function statusBar() {
  if (!ui.busy && !ui.error) return null;
  return el('div', { class: `status${ui.error ? ' err' : ''}` },
    ui.busy && el('span', { class: 'spinner' }),
    ui.error || `${ui.busy}… ${ui.progress.length ? '· ' + ui.progress.at(-1) : ''}`,
    ui.error && el('button', { class: 'link', onclick: () => { ui.error = null; render(); } }, 'Dismiss'));
}

function render({ keepForm = true } = {}) {
  // keep in-progress form edits across re-renders
  if (keepForm && document.getElementById('design-form')) state.design = readDesignForm();
  const app = document.getElementById('app');
  app.replaceChildren(
    el('header', {}, el('span', { class: 'logo' }, 'Simonline forum'), el('span', { class: 'muted' }, 'prototype a community before it exists'), statusBar()),
    el('div', { class: 'layout' },
      el('aside', { class: 'left' }, designForm(), personasCard()),
      el('main', {}, communityTabs(), mainView()),
      el('aside', { class: 'right' }, sidePanel()),
    ),
  );
}

render();
