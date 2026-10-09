import { selectNextStatement, composeAcceptedStatements, composeProfileComparison } from './tools.js';

const KEY = 'system-x-session-v1';
const blank = () => ({
  resume: '', jobDescription: '',
  // process 1
  controlProfile: '', controlFeedback: '', profileChanges: '',
  // process 2 / 3
  statements: [], // {text, rationale, status: 'pending'|'accepted', history: {versions: [...]}}
  currentIndex: -1, rating: 0, revisionFeedback: '',
  accepted: [],
  // process 4
  alignedProfile: '', comparisonHtml: '',
});
let state = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
const busy = { control: false, statements: false, modify: false, aligned: false };
const errors = {};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const save = () => localStorage.setItem(KEY, JSON.stringify(state));

async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

async function run(flag, fn) {
  busy[flag] = true; errors[flag] = ''; render();
  try { await fn(); } catch (e) { errors[flag] = e.message; }
  busy[flag] = false; save(); render();
}

// ---------- Process 1: [model generate]~ control_profile ----------
function generateControlProfile() {
  return run('control', async () => {
    const { controlProfile } = await api('/api/control-profile', { resume: state.resume, jobDescription: state.jobDescription });
    state.controlProfile = controlProfile;
    state.controlFeedback = ''; state.profileChanges = '';
  });
}

// ---------- Process 2: [model generate]~ experience_statements* + rationales* ----------
function generateExperienceStatements() {
  return run('statements', async () => {
    const { statements } = await api('/api/experience-statements', { resume: state.resume, jobDescription: state.jobDescription });
    state.statements = statements.map((s) => ({ ...s, status: 'pending', history: { versions: [{ text: s.text, rationale: s.rationale }] } }));
    state.accepted = [];
    // Process 3 begins: [tool select]
    state.currentIndex = selectNextStatement(state.statements);
    state.rating = 0; state.revisionFeedback = '';
  });
}

// ---------- Process 3: [tool compose] + [model modify]~ (loop) ----------
function regenerateStatement() {
  const s = state.statements[state.currentIndex];
  if (!s || !state.rating) return;
  return run('modify', async () => {
    const out = await api('/api/modify-statement', {
      resume: state.resume, jobDescription: state.jobDescription,
      statement: s.text, rationale: s.rationale, rating: state.rating,
      revisionFeedback: state.revisionFeedback, history: s.history,
    });
    Object.assign(s, { text: out.statement, rationale: out.rationale, history: out.history });
    state.rating = 0; state.revisionFeedback = '';
  });
}

// ---------- Process 3: [human select] accepted_statement + [tool compose] accepted_statements* ----------
function acceptStatement(versionIndex) {
  const s = state.statements[state.currentIndex];
  if (!s) return;
  const text = versionIndex == null ? s.text : s.history.versions[versionIndex].text;
  s.status = 'accepted';
  s.acceptedText = text;
  state.accepted = composeAcceptedStatements(state.accepted, text);
  state.currentIndex = selectNextStatement(state.statements);
  state.rating = 0; state.revisionFeedback = '';
  save(); render();
}

// ---------- Process 4: [model compose]~ aligned_profile + [tool compose] profile_comparison ----------
function composeAlignedProfile() {
  return run('aligned', async () => {
    const { alignedProfile } = await api('/api/aligned-profile', { controlProfile: state.controlProfile, acceptedStatements: state.accepted });
    state.alignedProfile = alignedProfile;
    state.comparisonHtml = composeProfileComparison(state.controlProfile, alignedProfile).html;
  });
}

function start() {
  state.resume = $('resume').value; state.jobDescription = $('jobDescription').value;
  if (!state.resume.trim() || !state.jobDescription.trim()) { alert('Paste both a resume and a job description.'); return; }
  state.alignedProfile = ''; state.comparisonHtml = '';
  save();
  // Processes 1 and 2 both start from resume + job_description; run them together.
  generateControlProfile();
  generateExperienceStatements();
}

// ---------- rendering ----------
const spinner = (label) => `<div class="loading"><span class="spin"></span>${esc(label)}</div>`;
const err = (k) => (errors[k] ? `<div class="error">${esc(errors[k])}</div>` : '');

function renderControl() {
  const el = $('control');
  if (busy.control) return (el.innerHTML = spinner('Generating control profile…'));
  if (!state.controlProfile) return (el.innerHTML = `${err('control')}<p class="muted">Start to generate a one-shot profile from the resume and job description.</p>`);
  el.innerHTML = `${err('control')}
    <p class="profile">${esc(state.controlProfile)}</p>
    <button class="link" data-act="regen-control">↻ Regenerate</button>
    <label>Your assessment of this profile <span class="hint">(control feedback)</span>
      <textarea id="controlFeedback" rows="3" placeholder="What works, what is off, what is missing?">${esc(state.controlFeedback)}</textarea></label>
    <label>Changes you would make <span class="hint">(profile changes)</span>
      <textarea id="profileChanges" rows="3" placeholder="e.g. Lead with the data-pipeline work; drop the generic soft skills.">${esc(state.profileChanges)}</textarea></label>`;
}

function renderReview() {
  const el = $('review');
  if (busy.statements) return (el.innerHTML = spinner('Generating experience statements…'));
  if (!state.statements.length) return (el.innerHTML = `${err('statements')}<p class="muted">Experience statements appear here after you start.</p>`);
  const progress = `<ol class="progress">${state.statements.map((s, i) =>
    `<li class="${s.status} ${i === state.currentIndex ? 'current' : ''}" title="${esc(s.text)}">${i + 1}</li>`).join('')}</ol>`;
  const s = state.statements[state.currentIndex];
  if (!s) {
    el.innerHTML = `${progress}<p class="done">All statements reviewed. Build the aligned profile on the right.</p>
      <button class="link" data-act="regen-statements">↻ Generate a fresh set of statements</button>`;
    return;
  }
  const versions = s.history.versions;
  const stars = [1, 2, 3, 4, 5].map((n) =>
    `<button class="star ${n <= state.rating ? 'on' : ''}" data-rate="${n}" aria-label="${n} of 5">★</button>`).join('');
  el.innerHTML = `${progress}${err('modify')}
    <div class="card">
      <div class="card-head">Statement ${state.currentIndex + 1} of ${state.statements.length} · version ${versions.length}</div>
      <p class="statement">${esc(s.text)}</p>
      <p class="rationale"><strong>Why:</strong> ${esc(s.rationale)}</p>
    </div>
    ${busy.modify ? spinner('Revising statement…') : `
    <div class="rate"><span>Rating</span>${stars}</div>
    <textarea id="revisionFeedback" rows="2" placeholder="What should change in the next version?">${esc(state.revisionFeedback)}</textarea>
    <div class="actions">
      <button data-act="regenerate" ${state.rating ? '' : 'disabled title="Rate the statement first"'}>Revise with feedback</button>
      <button class="primary" data-act="accept">Accept statement</button>
    </div>`}
    ${versions.length > 1 ? `<details class="history" open><summary>Iteration history (${versions.length} versions)</summary>
      <ol>${versions.map((v, i) => `<li>
        <div>${esc(v.text)}</div>
        <div class="meta">${v.rating ? `rated ${v.rating}/5` : 'current'}${v.feedback ? ` · “${esc(v.feedback)}”` : ''}
        ${i < versions.length - 1 && !busy.modify ? `<button class="link" data-accept-version="${i}">accept this version</button>` : ''}</div>
      </li>`).join('')}</ol></details>` : ''}`;
}

function renderAccepted() {
  $('accepted').innerHTML = state.accepted.length
    ? `<ol>${state.accepted.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>`
    : '<p class="muted">Accepted statements collect here.</p>';
}

function renderAligned() {
  const el = $('aligned');
  const can = state.controlProfile && state.accepted.length && !busy.aligned;
  const btn = `<button class="primary" data-act="aligned" ${can ? '' : 'disabled'}>${state.alignedProfile ? 'Rebuild' : 'Build'} aligned profile</button>`;
  if (busy.aligned) return (el.innerHTML = spinner('Composing aligned profile…'));
  el.innerHTML = `${err('aligned')}${btn}
    ${state.alignedProfile ? `<p class="profile">${esc(state.alignedProfile)}</p>
      <h3>Comparison with the control profile</h3>${state.comparisonHtml}` : ''}
    ${state.profileChanges || state.controlFeedback ? `<div class="aside"><h4>Your notes on the control profile</h4>
      ${state.controlFeedback ? `<p><strong>Assessment:</strong> ${esc(state.controlFeedback)}</p>` : ''}
      ${state.profileChanges ? `<p><strong>Changes you wanted:</strong> ${esc(state.profileChanges)}</p>` : ''}</div>` : ''}`;
}

function render() {
  $('start').disabled = busy.control || busy.statements;
  renderControl(); renderReview(); renderAccepted(); renderAligned();
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.rate) { state.rating = Number(t.dataset.rate); save(); return renderReview(); }
  if (t.dataset.acceptVersion != null) return acceptStatement(Number(t.dataset.acceptVersion));
  switch (t.dataset.act) {
    case 'start': return start();
    case 'regen-control': return generateControlProfile();
    case 'regen-statements': return generateExperienceStatements();
    case 'regenerate': return regenerateStatement();
    case 'accept': return acceptStatement();
    case 'aligned': return composeAlignedProfile();
    case 'reset':
      if (confirm('Clear the whole session?')) { state = blank(); save(); $('resume').value = ''; $('jobDescription').value = ''; render(); }
  }
});
document.addEventListener('input', (e) => {
  const id = e.target.id;
  if (['controlFeedback', 'profileChanges', 'revisionFeedback', 'resume', 'jobDescription'].includes(id)) {
    state[id] = e.target.value; save();
    if (id === 'controlFeedback' || id === 'profileChanges') renderAligned();
  }
});

$('resume').value = state.resume;
$('jobDescription').value = state.jobDescription;
render();
