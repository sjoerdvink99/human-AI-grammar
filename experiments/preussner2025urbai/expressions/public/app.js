// Frontend for System X. Names follow design.json identifiers (challenges, challengeRatings, editRegion, editPrompt,
// proposal, feedbackIndicators, improvementSuggestions, revision, submission, communityIdeas, needCategories,
// selectedIdea, reaction, comment).
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
};
const imgUrl = (name) => `/images/${name}`;
const levelClass = (l) => l.replace(/\s+/g, '-');

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = `toast${isError ? ' error' : ''}`;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.add('hidden'), isError ? 6000 : 3000);
}

const clientId = localStorage.clientId || (localStorage.clientId = crypto.randomUUID());

const state = {
  meta: null, projects: [], project: null, session: null,
  draftRatings: {}, editRegion: null, busy: null, // busy: {kind, version?, label}
  ideas: [], needFilter: null, selectedIdea: null, selectedIdeaVersion: null,
};

// ---------------------------------------------------------------- boot
async function boot() {
  state.meta = await api('GET', '/api/meta');
  state.projects = await api('GET', '/api/projects');
  const pid = localStorage.projectId && state.projects.find((p) => p.id === localStorage.projectId) ? localStorage.projectId : state.projects[0]?.id;
  renderProjectSelect(pid);
  if (pid) await openProject(pid);
}

function renderProjectSelect(selected) {
  const sel = $('#projectSelect');
  sel.replaceChildren(...state.projects.map((p) => el('option', { value: p.id, selected: p.id === selected }, p.title)));
}
$('#projectSelect').addEventListener('change', (e) => openProject(e.target.value));

async function openProject(id) {
  state.project = state.projects.find((p) => p.id === id);
  localStorage.projectId = id;
  const key = `session:${id}`;
  let session = null;
  if (localStorage[key]) session = await api('GET', `/api/sessions/${localStorage[key]}`).catch(() => null);
  if (!session) { session = await api('POST', '/api/sessions', { projectId: id }); localStorage[key] = session.id; }
  setSession(session);
  state.editRegion = null;
  $('#editPrompt').value = '';
  $('#revisionText').value = '';
  renderAll();
  loadIdeas();
}

function setSession(s) {
  state.session = s;
  state.draftRatings = { ...(s.challengeRatings ?? Object.fromEntries((s.challenges ?? []).map((c) => [c.category, 0]))) };
}

const currentProposal = () => state.session?.proposals.find((p) => p.version === state.session.currentVersion) ?? null;

function renderAll() { renderDesign(); renderSubmit(); renderCommunity(); }

// ---------------------------------------------------------------- tabs
$$('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
  if (name === 'community') loadIdeas();
  if (name === 'submit') renderSubmit();
}

// ---------------------------------------------------------------- design tab (processes 1 & 2)
function inRegionMode() {
  // edit_region is selectable on the site photo once challenges are rated and no proposal is being worked on
  return !!state.session?.challengeRatings && (!currentProposal() || state.regionMode);
}

function renderDesign() {
  const s = state.session; const p = state.project;
  if (!s || !p) return;
  $('#briefText').textContent = p.brief;
  const proposal = currentProposal();
  const regionMode = inRegionMode();
  const showOriginal = $('#showOriginal').checked;

  // main view: site photo while selecting, else the proposal being worked on
  const showSite = regionMode || !proposal || showOriginal;
  $('#mainImage').src = imgUrl(showSite ? p.sitePhoto : proposal.image);
  $('#imageCaption').textContent = showSite
    ? 'Site photo'
    : `Proposal v${proposal.version} — ${proposal.summary || proposal.instruction}`;
  $('#compareToggle').classList.toggle('hidden', !proposal || regionMode);
  $('#canvasWrap').classList.toggle('selecting', regionMode && !state.busy);
  $('#canvasHint').classList.toggle('hidden', !regionMode || !!state.editRegion || !!state.busy);
  drawRegion();

  const busy = state.busy;
  $('#canvasBusy').classList.toggle('hidden', !busy || !['extract', 'modify'].includes(busy.kind));
  $('#canvasBusy span').textContent = busy?.label ?? '';

  // A. challenges + ratings
  $('#extractBtn').textContent = s.challenges ? '↻ Find challenges again' : 'Find challenges';
  $('#extractBtn').disabled = !!busy;
  const list = $('#challengeList');
  list.replaceChildren(...(s.challenges ?? []).map((c) => el('li', {},
    el('div', { class: 'name' }, c.category),
    el('div', { class: 'note' }, c.note),
    el('div', { class: 'rating' },
      ...[0, 1, 2, 3, 4, 5].map((n) => el('button', {
        class: state.draftRatings[c.category] === n ? 'on' : '',
        title: `${n} — ${['not important', 'minor', 'some', 'important', 'very important', 'top priority'][n]}`,
        onclick: () => { state.draftRatings[c.category] = n; renderDesign(); },
      }, n)),
      el('span', { class: 'lbl' }, 'importance')))));
  const ratingsDirty = s.challenges && JSON.stringify(state.draftRatings) !== JSON.stringify(s.challengeRatings ?? null);
  $('#saveRatingsBtn').classList.toggle('hidden', !s.challenges || !ratingsDirty);

  // B. region + edit prompt
  const editUnlocked = !!s.challengeRatings && (regionMode || !proposal);
  $('#editCard').classList.toggle('locked', !editUnlocked);
  $('#editCard').classList.toggle('hidden', !!proposal && !state.regionMode);
  const r = state.editRegion;
  $('#regionStatus').textContent = r
    ? `Selected area: ${Math.round(r.w * 100)}% × ${Math.round(r.h * 100)}% of the photo (drag again to redo)`
    : 'No area selected — drag on the photo';
  $('#generateBtn').disabled = !!busy || !r;

  // C. feedback indicators + suggestions for the current proposal
  $('#feedbackCard').classList.toggle('hidden', !proposal || state.regionMode);
  if (proposal) {
    $('#feedbackVersion').textContent = `v${proposal.version}`;
    const ind = $('#indicatorList');
    if (busy?.kind === 'evaluate' && busy.version === proposal.version) ind.replaceChildren(loading('Assessing the proposal…'));
    else if (!proposal.indicators) ind.replaceChildren(el('button', { onclick: () => runEvaluate(proposal.version) }, 'Get AI feedback'));
    else ind.replaceChildren(...renderIndicators(proposal.indicators));
    const sug = $('#suggestionList');
    if (busy?.kind === 'suggest' && busy.version === proposal.version) sug.replaceChildren(loading('Writing suggestions…'));
    else if (!proposal.suggestions) sug.replaceChildren(proposal.indicators ? el('li', { onclick: () => runSuggest(proposal.version) }, 'Get suggestions') : '');
    else {
      sug.replaceChildren(...proposal.suggestions.map((t) => el('li', {
        onclick: () => { $('#revisionText').value = t; $('#revisionText').focus(); },
      }, t)), el('li', { class: 'muted', onclick: () => runSuggest(proposal.version) }, '↻ Other suggestions'));
    }
  }

  // D. revise
  $('#reviseCard').classList.toggle('hidden', !proposal || state.regionMode);
  $('#workingVersion').textContent = proposal ? `v${proposal.version}` : '';
  $('#reviseBtn').disabled = !!busy;
  $('#regenerateBtn').disabled = !!busy;

  // version strip (P2.5 human select)
  const strip = $('#versionStrip');
  strip.classList.toggle('hidden', !s.proposals.length);
  strip.replaceChildren(...s.proposals.map((v) => el('button', {
    class: `version${v.version === s.currentVersion && !state.regionMode ? ' current' : ''}`,
    title: v.instruction,
    onclick: () => selectVersion(v.version),
  },
  el('img', { src: imgUrl(v.image), alt: `v${v.version}` }),
  el('b', {}, `v${v.version}`), ` ${v.baseVersion ? `from v${v.baseVersion}` : 'from site'}`,
  el('div', { class: 'dots' }, ...(v.indicators ?? []).map((i) => el('span', { class: `dot ${levelClass(i.level)}`, title: `${i.indicator}: ${i.level}` }))))));
}

function renderIndicators(indicators) {
  return indicators.map((i) => el('div', { class: 'indicator' },
    el('span', {}, i.indicator),
    el('span', { class: `level ${levelClass(i.level)}` }, i.level),
    el('span', { class: 'reason' }, i.reason)));
}
const loading = (label) => el('div', { class: 'stage-loading' }, el('div', { class: 'spinner' }), label);

async function withBusy(busy, fn) {
  state.busy = busy; renderDesign();
  try { return await fn(); } catch (e) { toast(e.message, true); return null; } finally { state.busy = null; renderDesign(); }
}

// P1.1 [model extract]
$('#extractBtn').addEventListener('click', () => withBusy({ kind: 'extract', label: 'Looking for challenges in the photo…' }, async () => {
  setSession(await api('POST', `/api/sessions/${state.session.id}/challenges`));
}));

// P1.2 [human evaluate]
$('#saveRatingsBtn').addEventListener('click', async () => {
  try {
    setSession(await api('PUT', `/api/sessions/${state.session.id}/ratings`, { ratings: state.draftRatings }));
    toast('Ratings saved. Now mark an area on the photo.');
    renderDesign();
  } catch (e) { toast(e.message, true); }
});

// P1.3 [human select]: drag a rectangle on the photo -> editRegion (fractions of image size)
(() => {
  const wrap = $('#canvasWrap'); let start = null;
  const pos = (e) => {
    const r = $('#mainImage').getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  wrap.addEventListener('pointerdown', (e) => {
    if (!inRegionMode() || state.busy) return;
    start = pos(e); wrap.setPointerCapture(e.pointerId);
    state.editRegion = { x: start.x, y: start.y, w: 0, h: 0 }; drawRegion();
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!start) return;
    const p = pos(e);
    state.editRegion = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
    drawRegion();
  });
  wrap.addEventListener('pointerup', () => {
    if (!start) return; start = null;
    if (state.editRegion.w < 0.02 || state.editRegion.h < 0.02) state.editRegion = null;
    renderDesign();
  });
})();

function drawRegion() {
  const box = $('#regionBox'); const r = state.editRegion;
  const visible = r && inRegionMode();
  box.classList.toggle('hidden', !visible);
  if (visible) Object.assign(box.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
}

// P1.4 [human specify] + P1.5 [model modify]~ then P1.6 evaluate, P1.7 generate
$('#generateBtn').addEventListener('click', async () => {
  const editPrompt = $('#editPrompt').value.trim();
  if (!editPrompt) return toast('Describe the change you want first.', true);
  const ok = await withBusy({ kind: 'modify', label: 'Drawing your proposal… (this can take a minute)' }, async () => {
    setSession(await api('POST', `/api/sessions/${state.session.id}/proposals`, { editRegion: state.editRegion, editPrompt }));
    state.regionMode = false; state.editRegion = null;
    return true;
  });
  if (ok) await feedbackPipeline(state.session.currentVersion);
});

// P2.1 [human specify] revision + P2.2 [model modify]~ then evaluate + generate
$('#reviseBtn').addEventListener('click', async () => {
  const revision = $('#revisionText').value.trim();
  if (!revision) return toast('Write a revision, or click a suggestion.', true);
  const ok = await withBusy({ kind: 'modify', label: `Revising v${state.session.currentVersion}…` }, async () => {
    setSession(await api('POST', `/api/sessions/${state.session.id}/proposals`, { revision, baseVersion: state.session.currentVersion }));
    $('#revisionText').value = '';
    return true;
  });
  if (ok) await feedbackPipeline(state.session.currentVersion);
});

$('#regenerateBtn').addEventListener('click', async () => {
  const v = state.session.currentVersion;
  const ok = await withBusy({ kind: 'modify', label: `Regenerating v${v}…` }, async () => {
    setSession(await api('POST', `/api/sessions/${state.session.id}/proposals/${v}/regenerate`)); return true;
  });
  if (ok) await feedbackPipeline(v);
});

async function feedbackPipeline(version) {
  if (await runEvaluate(version)) await runSuggest(version);
}
function runEvaluate(version) {
  return withBusy({ kind: 'evaluate', version }, async () => {
    setSession(await api('POST', `/api/sessions/${state.session.id}/proposals/${version}/evaluate`)); return true;
  });
}
function runSuggest(version) {
  return withBusy({ kind: 'suggest', version }, async () => {
    setSession(await api('POST', `/api/sessions/${state.session.id}/proposals/${version}/suggestions`)); return true;
  });
}

// P2.5 [human select]: pick the version to continue from
async function selectVersion(version) {
  if (state.busy) return;
  try {
    setSession(await api('PUT', `/api/sessions/${state.session.id}/current`, { version }));
    state.regionMode = false; $('#showOriginal').checked = false;
    renderDesign(); renderSubmit();
  } catch (e) { toast(e.message, true); }
}

$('#showOriginal').addEventListener('change', renderDesign);
$('#newRegionBtn').addEventListener('click', () => { state.regionMode = true; state.editRegion = null; renderDesign(); });
$('#toSubmitBtn').addEventListener('click', () => showTab('submit'));

// ---------------------------------------------------------------- submit tab (process 3)
function renderSubmit() {
  const p = currentProposal();
  $('#submitImage').classList.toggle('hidden', !p);
  $('#submitEmpty').classList.toggle('hidden', !!p);
  $('#submitForm').classList.toggle('locked', !p);
  if (p) {
    $('#submitImage').src = imgUrl(p.image);
    const f = $('#submitForm');
    if (!f.elements.description.value) f.elements.description.value = p.summary || p.instruction;
  }
}

$('#submitForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = { sessionId: state.session.id, version: state.session.currentVersion, title: f.elements.title.value, description: f.elements.description.value, author: f.elements.author.value };
  try {
    const submission = await api('POST', '/api/submissions', body);
    f.reset();
    toast('Submitted! Sorting community ideas by need…');
    showTab('community');
    await assignNeeds(submission.id);
  } catch (err) { toast(err.message, true); }
});

// ---------------------------------------------------------------- community tab (processes 4–7)
// P4.1 [model assign] — triggered by each new submission
async function assignNeeds(submissionId) {
  $('#assignStatus').replaceChildren(loading('AI is assigning need categories…'));
  try { state.ideas = await api('POST', `/api/submissions/${submissionId}/assign-needs`); renderCommunity(); }
  catch (e) { toast(`Could not categorise ideas: ${e.message}`, true); }
  finally { $('#assignStatus').replaceChildren(); }
}

async function loadIdeas() {
  if (!state.project) return;
  state.ideas = await api('GET', `/api/projects/${state.project.id}/ideas`);
  renderCommunity();
}

const reactionIcon = { support: '👍', love: '❤️', unsure: '🤔', oppose: '👎' };
const reactionCounts = (idea) => Object.values(idea.reactions).reduce((a, r) => ({ ...a, [r]: (a[r] ?? 0) + 1 }), {});

function renderCommunity() {
  if (!state.meta) return;
  const counts = Object.fromEntries(state.meta.NEED_CATEGORIES.map((c) => [c, state.ideas.filter((i) => i.needCategories.includes(c)).length]));
  $('#needFilter').replaceChildren(
    el('button', { class: `chip${!state.needFilter ? ' active' : ''}`, onclick: () => { state.needFilter = null; renderCommunity(); } }, `All (${state.ideas.length})`),
    ...state.meta.NEED_CATEGORIES.map((c) => el('button', {
      class: `chip${state.needFilter === c ? ' active' : ''}`, disabled: !counts[c],
      onclick: () => { state.needFilter = c; renderCommunity(); },
    }, `${c} (${counts[c]})`)));
  const ideas = state.ideas.filter((i) => !state.needFilter || i.needCategories.includes(state.needFilter))
    .sort((a, b) => b.createdAt - a.createdAt);
  const grid = $('#ideaGrid');
  if (!ideas.length) { grid.replaceChildren(el('p', { class: 'muted' }, 'No ideas yet. Submit a proposal to start the conversation.')); return; }
  grid.replaceChildren(...ideas.map((idea) => {
    const rc = reactionCounts(idea);
    return el('div', { class: 'idea', onclick: () => openIdea(idea.id) },
      el('img', { src: imgUrl(idea.versions.at(-1).image), alt: idea.title }),
      el('div', { class: 'body' },
        el('div', { class: 'title' }, idea.title),
        el('div', { class: 'muted' }, `by ${idea.author}${idea.versions.length > 1 ? ` · ${idea.versions.length - 1} remix(es)` : ''}`),
        el('div', { class: 'chips' }, ...idea.needCategories.map((c) => el('span', { class: 'chip static' }, c))),
        el('div', { class: 'counts' }, ...state.meta.REACTIONS.map((r) => `${reactionIcon[r]} ${rc[r] ?? 0}  `), `💬 ${idea.comments.length}`)));
  }));
}

// P4.2 [human select] -> selected_idea
function openIdea(id) {
  state.selectedIdea = state.ideas.find((i) => i.id === id);
  state.selectedIdeaVersion = state.selectedIdea.versions.length;
  stopRemix();
  renderIdea();
  if (!$('#ideaDialog').open) $('#ideaDialog').showModal();
}
$('#closeIdea').addEventListener('click', () => { $('#ideaDialog').close(); renderCommunity(); });

function updateIdea(idea) {
  state.ideas = state.ideas.map((i) => (i.id === idea.id ? idea : i));
  state.selectedIdea = idea;
  renderIdea();
}

function renderIdea() {
  const idea = state.selectedIdea; if (!idea) return;
  const v = idea.versions.find((x) => x.version === state.selectedIdeaVersion) ?? idea.versions.at(-1);
  $('#ideaTitle').textContent = idea.title;
  $('#ideaImage').src = imgUrl(v.image);
  $('#ideaVersions').replaceChildren(...(idea.versions.length > 1 ? idea.versions : []).map((x) => el('button', {
    class: `version${x.version === v.version ? ' current' : ''}`, onclick: () => { state.selectedIdeaVersion = x.version; renderIdea(); },
  }, el('img', { src: imgUrl(x.image) }), el('b', {}, x.version === 1 ? 'Original' : `Remix ${x.version - 1}`), ` by ${x.author}`, x.note ? el('div', { class: 'muted' }, x.note) : null)));
  $('#ideaMeta').textContent = `by ${idea.author} · ${new Date(idea.createdAt).toLocaleString()}`;
  $('#ideaNeeds').replaceChildren(...idea.needCategories.map((c) => el('span', { class: 'chip static' }, c)));
  $('#ideaDescription').textContent = idea.description;
  $('#ideaIndicators').replaceChildren(...(idea.indicators ? renderIndicators(idea.indicators) : []));
  const rc = reactionCounts(idea); const mine = idea.reactions[clientId];
  $('#reactionBar').replaceChildren(...state.meta.REACTIONS.map((r) => el('button', {
    class: mine === r ? 'mine' : '', onclick: () => react(r),
  }, `${reactionIcon[r]} ${r} · ${rc[r] ?? 0}`)));
  $('#commentList').replaceChildren(...(idea.comments.length ? idea.comments.map((c) => el('li', {}, el('b', {}, c.author), ' ', c.text))
    : [el('li', { class: 'muted' }, 'No comments yet.')]));
}

// P5.1 [human evaluate] reaction
async function react(reaction) {
  try { updateIdea(await api('POST', `/api/submissions/${state.selectedIdea.id}/reactions`, { reaction, clientId })); }
  catch (e) { toast(e.message, true); }
}

// P6.1 [human evaluate] comment
$('#commentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    updateIdea(await api('POST', `/api/submissions/${state.selectedIdea.id}/comments`, { author: f.elements.author.value, text: f.elements.text.value }));
    f.elements.text.value = '';
  } catch (err) { toast(err.message, true); }
});

// P7.1 [human modify] remix: draw on the idea image
const remix = { strokes: [], tool: 'pen', drawing: null };
const canvas = $('#remixCanvas');
const ctx = canvas.getContext('2d');

$('#startRemix').addEventListener('click', () => {
  const img = $('#ideaImage');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  remix.strokes = []; redraw();
  canvas.classList.remove('hidden'); $('#remixTools').classList.remove('hidden'); $('#startRemix').classList.add('hidden');
  setTool('pen');
});
function stopRemix() {
  canvas.classList.add('hidden'); $('#remixTools').classList.add('hidden'); $('#startRemix').classList.remove('hidden');
  remix.strokes = []; $('#remixNote').value = '';
}
$('#cancelRemix').addEventListener('click', stopRemix);
$('#undoRemix').addEventListener('click', () => { remix.strokes.pop(); redraw(); });
$$('#remixTools [data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
function setTool(t) { remix.tool = t; $$('#remixTools [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t)); }

const cpos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height }; };
canvas.addEventListener('pointerdown', (e) => {
  const color = $('#penColor').value; const size = Number($('#penSize').value);
  if (remix.tool === 'text') {
    const text = prompt('Label text'); if (!text) return;
    remix.strokes.push({ type: 'text', text, color, size, ...cpos(e) }); redraw(); return;
  }
  canvas.setPointerCapture(e.pointerId);
  remix.drawing = { type: 'pen', color, size, points: [cpos(e)] };
  remix.strokes.push(remix.drawing);
});
canvas.addEventListener('pointermove', (e) => { if (remix.drawing) { remix.drawing.points.push(cpos(e)); redraw(); } });
canvas.addEventListener('pointerup', () => { remix.drawing = null; });

function redraw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const s of remix.strokes) {
    if (s.type === 'text') {
      ctx.font = `600 ${s.size * 2 + 10}px system-ui`; ctx.fillStyle = s.color;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.strokeText(s.text, s.x, s.y); ctx.fillText(s.text, s.x, s.y);
      continue;
    }
    ctx.strokeStyle = s.color; ctx.lineWidth = s.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
  }
}

$('#saveRemix').addEventListener('click', async () => {
  if (!remix.strokes.length) return toast('Draw something first.', true);
  const out = document.createElement('canvas');
  out.width = canvas.width; out.height = canvas.height;
  const o = out.getContext('2d');
  o.drawImage($('#ideaImage'), 0, 0); o.drawImage(canvas, 0, 0);
  try {
    const idea = await api('POST', `/api/submissions/${state.selectedIdea.id}/versions`, {
      imageData: out.toDataURL('image/png'), note: $('#remixNote').value, author: $("#commentForm").elements.author.value,
    });
    stopRemix();
    state.selectedIdeaVersion = idea.versions.length;
    updateIdea(idea);
    toast('Remix saved as a new version.');
  } catch (e) { toast(e.message, true); }
});

// ---------------------------------------------------------------- new project
$('#newProjectBtn').addEventListener('click', () => $('#projectDialog').showModal());
$('#projectForm').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'create') return;
  e.preventDefault();
  try {
    const project = await api('POST', '/api/projects', new FormData(e.target));
    $('#projectDialog').close(); e.target.reset();
    state.projects.push(project); renderProjectSelect(project.id);
    await openProject(project.id);
  } catch (err) { toast(err.message, true); }
});

boot().catch((e) => toast(e.message, true));
