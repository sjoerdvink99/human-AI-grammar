// CityCanvas frontend. State names follow design.json identifiers (without version suffix).
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const view = $('#view');

async function api(url, body, opts = {}) {
  const res = await fetch(url, body instanceof FormData ? { method: 'POST', body } : body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...opts } : opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

// ---- identity (needed for submission author, reactions and comments) ----
const me = JSON.parse(localStorage.getItem('me') || 'null') || { id: Math.random().toString(36).slice(2, 10), name: '' };
function saveMe() { localStorage.setItem('me', JSON.stringify(me)); $('#who').textContent = me.name ? `👤 ${me.name}` : '👤 set name'; }
function ensureName() {
  if (!me.name) { const n = prompt('Your display name for the community:'); if (!n?.trim()) return false; me.name = n.trim().slice(0, 40); saveMe(); }
  return true;
}
$('#who').onclick = () => { const n = prompt('Display name:', me.name); if (n?.trim()) { me.name = n.trim().slice(0, 40); saveMe(); } };
saveMe();

const FEEDBACK_LABELS = { city_requirements: 'City requirements', feasibility: 'Feasibility', cost: 'Cost', climate_impact: 'Climate impact' };
const NEED_LABELS = { seating: '🪑 Seating', greenery: '🌳 Greenery', shade: '⛱️ Shade', play: '🛝 Play', safe_mobility: '🚲 Safe mobility', lighting: '💡 Lighting', water: '💧 Water', culture_and_gathering: '🎭 Gathering & culture', other: '✨ Other' };

// ============ Create flow: processes 1 (develop), 2 (refine), 3 (submit) ============
let projects = [];
const S = {
  step: 'start',            // start | challenges | region | proposal | submit | done
  project_id: null,
  project_brief: '',        // project_brief_1
  site_photo: null,         // site_photo_1 {image_id,url}
  challenges: [],           // challenges_1*
  challenge_ratings: {},    // challenge_ratings_1*  {challenge_id: 1..5}
  edit_region: null,        // edit_region_1 {x,y,w,h} normalised
  edit_prompt: '',          // edit_prompt_1
  proposals: [],            // proposal_n, each {image_id,url,caption,instruction,feedback_indicators,improvement_suggestions}
  current: -1,              // index of the selected proposal version
  revision: '',             // revision_n
  busy: null, error: null,
  submission: null,         // submission_1
};
const STEPS = ['start', 'challenges', 'region', 'proposal', 'submit'];
const ratingsList = () => S.challenges.filter((c) => S.challenge_ratings[c.id]).map((c) => ({ challenge_id: c.id, label: c.label, rating: S.challenge_ratings[c.id] }));
const cur = () => S.proposals[S.current];

function header(title, hint) {
  const idx = STEPS.indexOf(S.step);
  return `<div class="steps">${STEPS.map((_, i) => `<i class="${i <= idx ? 'on' : ''}"></i>`).join('')}</div><h2>${title}</h2>${hint ? `<p class="hint">${hint}</p>` : ''}${S.error ? `<div class="error">⚠️ ${esc(S.error)}</div>` : ''}`;
}
const busy = (msg) => `<div class="card loading"><div class="spinner"></div><span>${esc(msg)}</span></div>`;

async function run(label, fn) {
  S.busy = label; S.error = null; renderCreate();
  try { await fn(); } catch (e) { S.error = e.message; }
  S.busy = null; renderCreate();
}

function renderCreate() {
  if (currentTab !== 'create') return;
  ({ start: renderStart, challenges: renderChallenges, region: renderRegion, proposal: renderProposal, submit: renderSubmit, done: renderDone })[S.step]();
}

// ---- P1 start state: project_brief_1 + site_photo_1 ----
function renderStart() {
  view.innerHTML = `${header('Start a proposal', 'Pick a participation project and take or upload a photo of the place you want to improve.')}
  <div class="card"><h3>1 · Participation project</h3><div class="projects">${projects.map((p) => `<button class="project ${p.id === S.project_id ? 'on' : ''}" data-id="${p.id}"><b>${esc(p.title)}</b></button>`).join('')}</div>
    <h3>Project requirements</h3><textarea id="brief" rows="5" placeholder="The project's requirements and goals">${esc(S.project_brief)}</textarea></div>
  <div class="card"><h3>2 · Photo of the location</h3>
    ${S.site_photo ? `<img class="photo" src="${S.site_photo.url}" alt="site photo">` : '<p class="hint">No photo yet.</p>'}
    <div class="row" style="margin-top:8px"><label class="secondary">📷 Take / upload<input id="file" type="file" accept="image/*" capture="environment" hidden></label><button class="secondary" id="sample">Use sample photo</button></div></div>
  ${S.busy ? busy(S.busy) : `<button class="primary" id="go" ${S.project_brief.trim() && S.site_photo ? '' : 'disabled'}>🔍 Identify challenges</button>`}`;
  $$('.project').forEach((b) => (b.onclick = () => { const p = projects.find((x) => x.id === b.dataset.id); S.project_id = p.id; S.project_brief = p.project_brief; renderCreate(); }));
  $('#brief').oninput = (e) => { S.project_brief = e.target.value; const go = $('#go'); if (go) go.disabled = !(S.project_brief.trim() && S.site_photo); };
  $('#file').onchange = (e) => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('photo', f); run('Uploading photo…', async () => { S.site_photo = await api('/api/photo', fd); }); };
  $('#sample').onclick = () => run('Preparing sample photo…', async () => { S.site_photo = await api('/api/photo/sample', {}); });
  const go = $('#go');
  if (go) go.onclick = () => run('AI is analysing the location for challenges…', async () => {
    // [model extract]
    const r = await api('/api/challenges', { project_brief: S.project_brief, site_photo_id: S.site_photo.image_id });
    Object.assign(S, { challenges: r.challenges, challenge_ratings: {}, step: 'challenges' });
  });
}

// ---- P1 [human evaluate]: challenge_ratings_1 ----
function renderChallenges() {
  const rated = Object.keys(S.challenge_ratings).length;
  view.innerHTML = `${header('How relevant are these challenges?', 'AI spotted these potential problems at the location. Rate how relevant each one is to you (1–5 stars).')}
  <img class="photo" src="${S.site_photo.url}" alt="">
  <div class="card" style="margin-top:10px">${S.challenges.map((c) => `<div class="challenge"><div><b>${esc(c.label)}</b><small>${esc(c.description)}</small><span class="tag">${esc(c.category.replaceAll('_', ' '))}</span></div>
    <div class="stars" data-id="${c.id}">${[1, 2, 3, 4, 5].map((n) => `<button data-n="${n}" class="${(S.challenge_ratings[c.id] || 0) >= n ? 'on' : ''}" aria-label="${n} stars">★</button>`).join('')}</div></div>`).join('')}</div>
  ${S.busy ? busy(S.busy) : `<div class="row"><button class="secondary" id="back">Back</button><button class="secondary" id="again">↻ Re-analyse</button></div><p></p>
  <button class="primary" id="next" ${rated ? '' : 'disabled'}>Next: mark the area to change</button>`}`;
  $$('.stars').forEach((s) => $$('button', s).forEach((b) => (b.onclick = () => { S.challenge_ratings[s.dataset.id] = Number(b.dataset.n); renderCreate(); })));
  if (S.busy) return;
  $('#back').onclick = () => { S.step = 'start'; renderCreate(); };
  $('#again').onclick = () => run('Re-analysing…', async () => {
    const r = await api('/api/challenges', { project_brief: S.project_brief, site_photo_id: S.site_photo.image_id });
    Object.assign(S, { challenges: r.challenges, challenge_ratings: {} });
  });
  $('#next').onclick = () => { S.step = 'region'; renderCreate(); };
}

// ---- P1 [human select] edit_region_1 + [human specify] edit_prompt_1 → [model modify]~ → evaluate → generate ----
function renderRegion() {
  view.innerHTML = `${header('Mark the area & describe your idea', 'Drag on the photo to mark the area you want to change, then describe the change.')}
  <div class="photo-wrap" id="pw"><img class="photo" src="${S.site_photo.url}" alt="" draggable="false"><div class="region" id="reg" hidden></div></div>
  <div class="card" style="margin-top:10px"><h3>Your idea</h3>
    <textarea id="ep" placeholder="e.g. Replace the parked cars with two benches and a tree for shade">${esc(S.edit_prompt)}</textarea>
    <p class="caption">Your priorities: ${ratingsList().sort((a, b) => b.rating - a.rating).map((r) => `<span class="tag">${esc(r.label)} ${'★'.repeat(r.rating)}</span>`).join(' ')}</p></div>
  ${S.busy ? busy(S.busy) : `<div class="row"><button class="secondary" id="back">Back</button></div><p></p><button class="primary" id="go">✨ Visualise my idea</button>`}`;
  const pw = $('#pw'), reg = $('#reg');
  const draw = () => { if (!S.edit_region) { reg.hidden = true; return; } const r = S.edit_region; Object.assign(reg.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }); reg.hidden = false; };
  draw();
  let start = null;
  const pos = (e) => { const b = pw.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) }; };
  pw.onpointerdown = (e) => { if (S.busy) return; pw.setPointerCapture(e.pointerId); start = pos(e); };
  pw.onpointermove = (e) => { if (!start) return; const p = pos(e); S.edit_region = { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; draw(); };
  pw.onpointerup = () => { start = null; if (S.edit_region && (S.edit_region.w < 0.03 || S.edit_region.h < 0.03)) { S.edit_region = null; draw(); } };
  $('#ep').oninput = (e) => (S.edit_prompt = e.target.value);
  if (S.busy) return;
  $('#back').onclick = () => { S.step = 'challenges'; renderCreate(); };
  $('#go').onclick = () => {
    if (!S.edit_region) { S.error = 'Please drag on the photo to mark the area you want to change.'; return renderCreate(); }
    if (!S.edit_prompt.trim()) { S.error = 'Please describe the change you want.'; return renderCreate(); }
    developRound({ base_image_id: S.site_photo.image_id, edit_region: S.edit_region, instruction: S.edit_prompt.trim(), first: true });
  };
}

/** One round: [model modify]~ → [model evaluate] → [model generate]~ (shared by P1 and P2). */
async function developRound({ base_image_id, edit_region, instruction, first }) {
  const ctx = { project_brief: S.project_brief, challenge_ratings: ratingsList() };
  S.busy = '🎨 Generative AI is visualising your idea…'; S.error = null; renderCreate();
  try {
    const p = await api('/api/proposals', { ...ctx, base_image_id, edit_region, instruction });
    const proposal = { image_id: p.image_id, url: p.url, caption: p.caption, instruction, base_image_id, edit_region, feedback_indicators: null, improvement_suggestions: null };
    S.proposals.push(proposal); S.current = S.proposals.length - 1; S.revision = '';
    if (first) S.step = 'proposal';
    S.busy = '📋 Assessing city requirements, feasibility, cost and climate impact…'; renderCreate();
    proposal.feedback_indicators = (await api('/api/evaluate', { ...ctx, proposal_id: p.image_id })).feedback_indicators;
    S.busy = '💡 Generating suggestions for improvement…'; renderCreate();
    proposal.improvement_suggestions = (await api('/api/suggestions', { ...ctx, proposal_id: p.image_id, feedback_indicators: proposal.feedback_indicators })).improvement_suggestions;
  } catch (e) { S.error = e.message; }
  S.busy = null; renderCreate();
}

async function completeAssessment(p) {
  const ctx = { project_brief: S.project_brief, challenge_ratings: ratingsList() };
  await run('📋 Re-assessing…', async () => {
    if (!p.feedback_indicators) p.feedback_indicators = (await api('/api/evaluate', { ...ctx, proposal_id: p.image_id })).feedback_indicators;
    p.improvement_suggestions = (await api('/api/suggestions', { ...ctx, proposal_id: p.image_id, feedback_indicators: p.feedback_indicators })).improvement_suggestions;
  });
}

// ---- P1 result / P2 refine loop: proposal_n + feedback_indicators_n + improvement_suggestions_n ----
function renderProposal() {
  const p = cur();
  view.innerHTML = `${header('Your visual proposal', 'Review the AI assessment, then refine your idea or submit it.')}
  <img class="photo" src="${p.url}" alt="proposal">
  ${p.caption ? `<p class="caption">🎨 ${esc(p.caption)}</p>` : ''}
  <h3>Versions <small style="font-weight:400;color:var(--muted)">(tap to compare / continue from one)</small></h3>
  <div class="versions"><button data-i="-1"><img src="${S.site_photo.url}" alt=""><span>photo</span></button>${S.proposals.map((v, i) => `<button data-i="${i}" class="${i === S.current ? 'on' : ''}"><img src="${v.url}" alt=""><span>v${i + 1}</span></button>`).join('')}</div>
  <h3>Assessment</h3>
  ${p.feedback_indicators ? `<div class="indicators">${p.feedback_indicators.map((f) => `<div class="indicator ${f.level}"><b>${FEEDBACK_LABELS[f.dimension]}</b><span class="level">${f.level}</span><div>${esc(f.reason)}</div></div>`).join('')}</div>` : S.busy ? '' : '<p class="hint">Not assessed yet.</p>'}
  <h3>Suggestions for improvement</h3>
  ${p.improvement_suggestions ? `${p.improvement_suggestions.map((s, i) => `<button class="suggestion ${S.revision === s ? 'on' : ''}" data-i="${i}">💡 <span>${esc(s)}</span></button>`).join('')}
    <button class="link" id="regensugg">↻ Other suggestions</button>` : S.busy ? '' : '<button class="secondary" id="assess">Assess this version</button>'}
  ${S.busy ? busy(S.busy) : `<div class="card" style="margin-top:12px"><h3 style="margin-top:0">Refine your idea</h3>
    <textarea id="rev" placeholder="Pick a suggestion above or describe a further change…">${esc(S.revision)}</textarea><p></p>
    <div class="row"><button class="secondary" id="regen" title="Generate the same change again">↻ Regenerate v${S.current + 1}</button><button class="primary" id="refine">Refine again</button></div></div>
    <button class="primary" id="submit">✅ Submit this idea</button>`}`;
  $$('.versions button').forEach((b) => (b.onclick = () => {
    const i = Number(b.dataset.i);
    if (i === -1) { window.open(S.site_photo.url, '_blank'); return; }
    S.current = i; S.revision = ''; renderCreate(); // [human select] → back to proposal state (closes the loop)
  }));
  $$('.suggestion').forEach((b) => (b.onclick = () => { S.revision = p.improvement_suggestions[Number(b.dataset.i)]; renderCreate(); $('#rev')?.focus(); }));
  if (S.busy) return;
  $('#assess')?.addEventListener('click', () => completeAssessment(p));
  $('#regensugg')?.addEventListener('click', () => { p.improvement_suggestions = null; completeAssessment(p); });
  $('#rev').oninput = (e) => (S.revision = e.target.value);
  $('#refine').onclick = () => {
    if (!S.revision.trim()) { S.error = 'Describe a change or pick a suggestion first.'; return renderCreate(); }
    // P2 [human specify] revision_n → [model modify]~ on the whole current proposal
    developRound({ base_image_id: p.image_id, edit_region: null, instruction: S.revision.trim() });
  };
  $('#regen').onclick = () => {
    // regeneration of the same generative step; result becomes a new version, earlier one kept
    developRound({ base_image_id: p.base_image_id, edit_region: p.edit_region, instruction: p.instruction });
  };
  $('#submit').onclick = () => { S.step = 'submit'; S.error = null; renderCreate(); };
}

// ---- P3 [human specify]: submission_1 ----
function renderSubmit() {
  const p = cur();
  view.innerHTML = `${header('Submit your idea', 'Your proposal will be shared with the city and the community.')}
  <img class="photo" src="${p.url}" alt="">
  <div class="card" style="margin-top:10px">
    <h3 style="margin-top:0">Title</h3><input type="text" id="title" maxlength="80" placeholder="e.g. Shady benches by the river">
    <h3>Describe your idea</h3><textarea id="desc" maxlength="600">${esc(S.proposals.filter((_, i) => i <= S.current).map((v) => v.instruction).join('. '))}</textarea>
    <h3>Your name</h3><input type="text" id="author" maxlength="40" value="${esc(me.name)}">
  </div>
  ${S.busy ? busy(S.busy) : `<div class="row"><button class="secondary" id="back">Back to editing</button></div><p></p><button class="primary" id="send">Submit to participation project</button>`}`;
  if (S.busy) return;
  $('#back').onclick = () => { S.step = 'proposal'; renderCreate(); };
  $('#send').onclick = () => {
    const title = $('#title').value.trim(), description = $('#desc').value.trim(), author = $('#author').value.trim();
    if (!title || !description || !author) { S.error = 'Please fill in title, description and your name.'; return renderCreate(); }
    me.name = author; saveMe();
    run('Submitting…', async () => {
      const r = await api('/api/submissions', { proposal_id: p.image_id, title, description, author, author_id: me.id, project_id: S.project_id, caption: p.caption, challenge_ratings: ratingsList(), feedback_indicators: p.feedback_indicators || [] });
      S.submission = r.submission; S.step = 'done';
    });
  };
}

function renderDone() {
  view.innerHTML = `<h2>🎉 Thank you!</h2><p class="hint">Your idea “${esc(S.submission.title)}” was submitted to the participation project.</p>
  <img class="photo" src="${S.submission.image_url}" alt=""><p></p>
  <button class="primary" id="explore">Explore community ideas</button><p></p><button class="secondary" id="new" style="width:100%">Start a new proposal</button>`;
  $('#explore').onclick = () => switchTab('community');
  $('#new').onclick = () => { Object.assign(S, { step: 'start', site_photo: null, challenges: [], challenge_ratings: {}, edit_region: null, edit_prompt: '', proposals: [], current: -1, revision: '', submission: null, error: null }); renderCreate(); };
}

// ============ Community: processes 4 (explore), 5 (react), 6 (comment), 7 (edit) ============
const C = { ideas: [], assignments: null, filter: 'all', clusterError: null, selected: null, editing: false };

async function renderCommunity() {
  view.innerHTML = `<h2>Community ideas</h2><p class="hint">Proposals from your neighbours, grouped by common needs.</p>${busy('Loading ideas…')}`;
  try { C.ideas = (await api(`/api/ideas?viewer=${me.id}`)).ideas; } catch (e) { view.innerHTML = `<div class="error">${esc(e.message)}</div>`; return; }
  drawCommunity(true);
  if (!C.assignments || C.ideas.some((i) => !C.assignments[i.id])) {
    try { C.assignments = (await api('/api/ideas/cluster', {})).assignments; C.clusterError = null; } // [model assign]
    catch (e) { C.clusterError = e.message; }
    if (currentTab === 'community' && !C.selected) drawCommunity(false);
  }
}

function ideaCard(i) {
  return `<button class="idea ${i.author_id === me.id ? 'mine' : ''}" data-id="${i.id}"><img src="${i.image_url}" alt=""><div><b>${esc(i.title)}</b><br><small>${i.author_id === me.id ? 'Your idea' : esc(i.author)} · ❤️ ${i.like_count} · 💬 ${i.comments.length}</small></div></button>`;
}

function drawCommunity(clustering) {
  if (currentTab !== 'community' || C.selected) return;
  let body;
  if (clustering && !C.assignments) body = busy('AI is grouping ideas by common needs…') + `<div class="idea-grid">${C.ideas.map(ideaCard).join('')}</div>`;
  else if (!C.assignments) body = `<div class="error">Grouping unavailable: ${esc(C.clusterError)}</div><div class="idea-grid">${C.ideas.map(ideaCard).join('')}</div>`;
  else {
    const groups = {};
    for (const i of C.ideas) (groups[C.assignments[i.id] || 'other'] ??= []).push(i);
    const needs = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
    body = `<div class="chips"><button class="chip ${C.filter === 'all' ? 'on' : ''}" data-f="all">All</button>${needs.map((n) => `<button class="chip ${C.filter === n ? 'on' : ''}" data-f="${n}">${NEED_LABELS[n]} (${groups[n].length})</button>`).join('')}</div>
      ${needs.filter((n) => C.filter === 'all' || C.filter === n).map((n) => `<div class="group"><h3>${NEED_LABELS[n]}<small>${groups[n].length} idea${groups[n].length > 1 ? 's' : ''}</small></h3><div class="idea-grid">${groups[n].map(ideaCard).join('')}</div></div>`).join('')}`;
  }
  view.innerHTML = `<h2>Community ideas</h2><p class="hint">Proposals from your neighbours, grouped by common needs.</p>${body}`;
  $$('.chip').forEach((c) => (c.onclick = () => { C.filter = c.dataset.f; drawCommunity(false); }));
  $$('.idea').forEach((b) => (b.onclick = () => openIdea(b.dataset.id))); // P4 [human select] → selected_idea_1
}

async function openIdea(id) {
  C.selected = (await api(`/api/ideas/${id}?viewer=${me.id}`)).idea; C.editing = false; C.version = C.selected.versions.length - 1;
  drawIdea();
}

function drawIdea() {
  const i = C.selected;
  if (C.editing) return drawEditor();
  const v = i.versions[C.version];
  view.innerHTML = `<button class="link" id="back">← All ideas</button>
  <img class="photo" src="${v.url}" alt="">
  ${i.versions.length > 1 ? `<div class="versions" style="margin-top:6px">${i.versions.map((x, k) => `<button data-k="${k}" class="${k === C.version ? 'on' : ''}"><img src="${x.url}" alt=""><span>v${k + 1}</span></button>`).join('')}</div><p class="caption">Version ${C.version + 1} by ${esc(v.author)}${v.note ? ` — ${esc(v.note)}` : ''}</p>` : ''}
  <h2>${esc(i.title)}</h2><p class="hint">by ${esc(i.author)}${C.assignments?.[i.id] ? ` · <span class="tag">${NEED_LABELS[C.assignments[i.id]]}</span>` : ''}</p>
  <p>${esc(i.description)}</p>
  <div class="row"><button class="secondary like ${i.liked ? 'on' : ''}" id="like">${i.liked ? '❤️' : '🤍'} ${i.like_count} Support</button><button class="secondary" id="edit">✏️ Edit idea</button></div>
  <div class="card" style="margin-top:12px"><h3 style="margin-top:0">Discussion (${i.comments.length})</h3>
    ${i.comments.map((c) => `<div class="comment"><b>${esc(c.author)}</b> <small>${new Date(c.created_at).toLocaleDateString()}</small><div>${esc(c.text)}</div></div>`).join('') || '<p class="hint">No comments yet — start the discussion.</p>'}
    <p></p><textarea id="ctext" placeholder="Share feedback on this idea…"></textarea><p></p><button class="primary" id="csend">Post comment</button></div>`;
  $('#back').onclick = () => { C.selected = null; drawCommunity(false); };
  $$('.versions button').forEach((b) => (b.onclick = () => { C.version = Number(b.dataset.k); drawIdea(); }));
  // P5 [human evaluate] reaction_1
  $('#like').onclick = async () => { C.selected = (await api(`/api/ideas/${i.id}/like`, { viewer: me.id })).idea; drawIdea(); };
  // P6 [human evaluate] comment_1
  $('#csend').onclick = async () => {
    const text = $('#ctext').value.trim(); if (!text || !ensureName()) return;
    C.selected = (await api(`/api/ideas/${i.id}/comments`, { author: me.name, text, viewer: me.id })).idea; drawIdea();
  };
  // P7 [human modify]
  $('#edit').onclick = () => { if (!ensureName()) return; C.editing = true; drawIdea(); };
}

// ---- P7 [human modify]: selected_idea_1 → selected_idea_2 (a simple drawing / sticker editor) ----
function drawEditor() {
  const i = C.selected;
  const base = i.versions[C.version];
  view.innerHTML = `<button class="link" id="cancel">← Cancel editing</button><h2>Develop “${esc(i.title)}” further</h2>
  <p class="hint">Draw or place stickers on the image. Your edit is saved as a new version credited to you.</p>
  <canvas class="edit" id="cv"></canvas>
  <div class="editor-tools" id="tools">
    ${['🌳', '🪑', '🌷', '💡', '🚲', '⛱️', '🛝', '💧'].map((s) => `<button data-sticker="${s}">${s}</button>`).join('')}
    <button data-tool="brush" class="on">🖌️</button>
    ${['#2e9d5b', '#8a5a33', '#f2b01e', '#2d6cdf', '#ffffff', '#555555'].map((c) => `<button class="swatch" data-color="${c}" style="background:${c}"></button>`).join('')}
    <button id="undo">↶</button>
  </div>
  <input type="text" id="note" placeholder="What did you change? (optional)"><p></p>
  <button class="primary" id="save">Save as new version</button>`;
  const cv = $('#cv'), ctx = cv.getContext('2d');
  const img = new Image();
  const ops = [];
  let tool = { kind: 'brush' }, color = '#2e9d5b', cur = null;
  const redraw = () => {
    ctx.drawImage(img, 0, 0);
    for (const o of ops) {
      if (o.kind === 'stroke') { ctx.strokeStyle = o.color; ctx.lineWidth = o.width; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); o.pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); }
      else { ctx.font = `${o.size}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.sticker, o.x, o.y); }
    }
  };
  img.onload = () => { cv.width = img.naturalWidth; cv.height = img.naturalHeight; redraw(); };
  img.src = base.url;
  const pos = (e) => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) * cv.width / b.width, y: (e.clientY - b.top) * cv.height / b.height }; };
  cv.onpointerdown = (e) => {
    cv.setPointerCapture(e.pointerId);
    const p = pos(e);
    if (tool.kind === 'sticker') { ops.push({ kind: 'sticker', sticker: tool.sticker, x: p.x, y: p.y, size: cv.width / 9 }); redraw(); return; }
    cur = { kind: 'stroke', color, width: cv.width / 80, pts: [p] }; ops.push(cur);
  };
  cv.onpointermove = (e) => { if (cur) { cur.pts.push(pos(e)); redraw(); } };
  cv.onpointerup = () => (cur = null);
  $$('#tools button').forEach((b) => (b.onclick = () => {
    if (b.id === 'undo') { ops.pop(); redraw(); return; }
    if (b.dataset.color) { color = b.dataset.color; tool = { kind: 'brush' }; }
    else if (b.dataset.sticker) tool = { kind: 'sticker', sticker: b.dataset.sticker };
    else tool = { kind: 'brush' };
    $$('#tools button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
  }));
  $('#cancel').onclick = () => { C.editing = false; drawIdea(); };
  $('#save').onclick = async () => {
    if (!ops.length) { alert('Make a change first.'); return; }
    $('#save').disabled = true;
    C.selected = (await api(`/api/ideas/${i.id}/versions`, { image: cv.toDataURL('image/png'), author: me.name, note: $('#note').value, viewer: me.id })).idea;
    C.editing = false; C.version = C.selected.versions.length - 1; drawIdea();
  };
}

// ============ tabs ============
let currentTab = 'create';
function switchTab(tab) {
  currentTab = tab;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  if (tab === 'create') renderCreate(); else { C.selected = null; renderCommunity(); }
}
$$('.tab').forEach((t) => (t.onclick = () => switchTab(t.dataset.tab)));

api('/api/projects').then((r) => { projects = r.projects; renderCreate(); });
