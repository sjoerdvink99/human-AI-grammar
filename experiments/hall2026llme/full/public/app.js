import {
  initItems,
  selectNextStatement,
  composeRegeneration,
  applyRevision,
  acceptStatement,
  gatherAccepted,
  wordDiff,
} from './tools.js';

// ---- Application state, named after design identifiers ----
const KEY = 'system-x-state-v1';
const empty = () => ({
  resume: '', // resume_1
  jobDescription: '', // job_description_1
  controlProfile: null, // control_profile_1
  controlFeedback: '', // control_feedback_1
  profileChanges: '', // profile_changes_1
  reviewSubmitted: false,
  experienceStatements: null, // experience_statements_1*
  rationales: null, // rationales_1*
  items: [], // per statement: statement_1, rationale_1, iteration_history, accepted_statement_1
  acceptedStatements: [], // accepted_statements_1*
  alignedProfile: null, // aligned_profile_1
});
let state = load();
const drafts = {}; // per-item rating_1 / revision_feedback_1 drafts (not yet submitted)
const busy = {}; // pending generative calls

function load() {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return empty(); }
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
const $ = (id) => document.getElementById(id);

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: 'Bad response' }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function setStatus(id, text, kind = '') {
  const el = $(id);
  el.textContent = text;
  el.className = `status ${kind}`;
}

// ---- Process 1: Create control professional profile ----
async function runControlProfile() {
  state.resume = $('resume').value.trim();
  state.jobDescription = $('job_description').value.trim();
  if (!state.resume || !state.jobDescription) return setStatus('p1-status', 'Please provide both a resume and a job description.', 'error');
  busy.control = true; render();
  setStatus('p1-status', 'Writing your professional profile…', 'loading');
  try {
    // [model generate]~
    const { controlProfile } = await api('/api/control-profile', { resume: state.resume, jobDescription: state.jobDescription });
    state.controlProfile = controlProfile;
    setStatus('p1-status', '');
  } catch (e) {
    setStatus('p1-status', `Could not generate the profile: ${e.message}`, 'error');
  }
  busy.control = false; save(); render();
}

async function submitReview() {
  // [human evaluate] -> control_feedback_1 ; [human specify] -> profile_changes_1
  state.controlFeedback = $('control_feedback').value.trim();
  state.profileChanges = $('profile_changes').value.trim();
  if (!state.controlFeedback) return setStatus('review-status', 'Please say what the profile gets right or wrong.', 'error');
  if (!state.profileChanges) return setStatus('review-status', 'Please describe the changes you would prefer.', 'error');
  setStatus('review-status', '');
  state.reviewSubmitted = true; save();
  // Process 2 is triggered after reviewing the control profile.
  if (!state.experienceStatements) await runExperienceStatements();
  else render();
  $('p3').scrollIntoView({ behavior: 'smooth' });
}

// ---- Process 2: Generate experience statements ----
async function runExperienceStatements() {
  busy.statements = true; render();
  setStatus('p2-status', 'Writing three experience statements with rationales…', 'loading');
  try {
    // [model generate]~ from resume_1 + job_description_1
    const { experienceStatements, rationales } = await api('/api/experience-statements', {
      resume: state.resume, jobDescription: state.jobDescription,
    });
    state.experienceStatements = experienceStatements;
    state.rationales = rationales;
    state.items = initItems(experienceStatements, rationales);
    state.acceptedStatements = [];
    state.alignedProfile = null;
    setStatus('p2-status', '');
  } catch (e) {
    setStatus('p2-status', `Could not generate statements: ${e.message}`, 'error');
  }
  busy.statements = false; save(); render();
}

// ---- Process 3: Refine and accept experience statements ----
async function revise(i) {
  const item = state.items[i];
  const d = drafts[i] || {};
  let composed;
  try {
    // [tool compose]: rating_1 + revision_feedback_1 -> iteration_history_2 + regeneration_prompt_1
    composed = composeRegeneration(item, d.rating, d.feedback);
  } catch (e) {
    d.error = e.message; drafts[i] = d; return render();
  }
  busy[`rev${i}`] = true; d.error = ''; drafts[i] = d; render();
  try {
    // [model modify]~ -> statement_1 + rationale_1 + iteration_history (loop back)
    const revised = await api('/api/revise-statement', {
      resume: state.resume,
      jobDescription: state.jobDescription,
      statement: item.statement,
      rationale: item.rationale,
      iterationHistory: composed.history,
      regenerationPrompt: composed.regenerationPrompt,
    });
    state.items[i] = applyRevision(item, composed.history, revised);
    drafts[i] = {};
  } catch (e) {
    d.error = `Revision failed: ${e.message}`;
  }
  busy[`rev${i}`] = false; save(); render();
}

function accept(i) {
  // [human select] -> accepted_statement_1 ; [tool compose] -> accepted_statements_1*
  state.items[i] = acceptStatement(state.items[i]);
  state.acceptedStatements = gatherAccepted(state.items);
  save();
  // Process 4 starts once all three statements have been accepted.
  if (state.acceptedStatements.length === 3 && !state.alignedProfile) runAlignedProfile();
  else render();
}

function reopen(i) {
  state.items[i] = { ...state.items[i], accepted: null };
  state.acceptedStatements = gatherAccepted(state.items);
  state.alignedProfile = null;
  save(); render();
}

// ---- Process 4: Synthesize and compare profiles ----
async function runAlignedProfile() {
  busy.aligned = true; render();
  setStatus('p4-status', 'Combining your accepted statements into an aligned profile…', 'loading');
  try {
    // [model compose]~ : control_profile_1 + accepted_statements_1* -> aligned_profile_1
    const { alignedProfile } = await api('/api/aligned-profile', {
      controlProfile: state.controlProfile, acceptedStatements: state.acceptedStatements,
    });
    state.alignedProfile = alignedProfile;
    setStatus('p4-status', '');
  } catch (e) {
    setStatus('p4-status', `Could not compose the aligned profile: ${e.message}`, 'error');
  }
  busy.aligned = false; save(); render();
  $('p4').scrollIntoView({ behavior: 'smooth' });
}

// [tool compose] -> profile_comparison_1 (side-by-side view)
function renderComparison() {
  const left = $('cmp-left'), right = $('cmp-right');
  left.replaceChildren(); right.replaceChildren();
  if (!state.controlProfile) return;
  if (!state.alignedProfile) { left.textContent = state.controlProfile; return; }
  const { left: L, right: R } = wordDiff(state.controlProfile, state.alignedProfile);
  for (const [el, toks] of [[left, L], [right, R]])
    for (const t of toks) {
      const s = document.createElement('span');
      s.textContent = t.t;
      if (t.k !== 'same') s.className = t.k;
      el.append(s);
    }
  $('profile_comparison').classList.toggle('diff-on', $('show-diff').checked);
}

// ---- Rendering ----
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v !== undefined && v !== false) e[k] = v;
  }
  e.append(...kids.filter((k) => k != null));
  return e;
}

function renderStatements() {
  const list = $('statement-list');
  list.replaceChildren();
  // [tool select]: present the next not-yet-accepted statement for refinement
  const current = selectNextStatement(state.items);
  state.items.forEach((item, i) => {
    const isCur = i === current;
    const accepted = item.accepted != null;
    const d = (drafts[i] ||= {});
    const pending = busy[`rev${i}`];
    const badge = accepted ? 'Accepted' : isCur ? 'Refining now' : 'Up next';
    const versions = item.history.length;
    const body = el('div', { class: 'stmt-body' },
      el('p', { class: 'text', textContent: accepted ? item.accepted : item.statement }),
      el('div', { class: 'rationale' }, el('b', { textContent: 'Why this shows your strengths' }), item.rationale),
    );
    if (isCur) {
      const rating = el('div', { class: 'rating' }, el('span', { textContent: 'How well does it fit you and the role?' }));
      for (let r = 1; r <= 5; r++)
        rating.append(el('button', {
          class: d.rating === r ? 'on' : '', textContent: String(r), disabled: pending,
          title: ['Poor fit', 'Weak fit', 'Okay', 'Good fit', 'Excellent fit'][r - 1],
          onclick: () => { d.rating = r; render(); },
        }));
      rating.append(el('span', { class: 'scale', textContent: '1 = poor · 5 = excellent' }));
      const fb = el('textarea', {
        rows: 3, value: d.feedback || '', disabled: pending,
        placeholder: 'What should change? e.g. "Mention the budget I managed", "less jargon"…',
        oninput: (e) => { d.feedback = e.target.value; },
      });
      body.append(
        rating,
        el('label', {}, 'Your feedback', fb),
        el('div', { class: 'row-actions' },
          el('button', { class: 'primary', textContent: pending ? 'Revising…' : 'Revise statement', disabled: pending, onclick: () => revise(i) }),
          el('button', { class: 'accept', textContent: 'Accept this statement', disabled: pending, onclick: () => accept(i) }),
        ),
        el('div', { class: `status ${d.error ? 'error' : pending ? 'loading' : ''}`, textContent: d.error || (pending ? 'The model is revising this statement using your rating, feedback and history…' : '') }),
      );
    }
    if (accepted && !busy.aligned)
      body.append(el('div', { class: 'row-actions' }, el('button', { class: 'ghost', textContent: 'Reopen for refinement', onclick: () => reopen(i) })));
    if (versions > 1) {
      const ol = el('ol');
      item.history.forEach((h) => ol.append(el('li', {},
        el('div', { textContent: h.statement }),
        el('div', { class: 'meta', textContent: h.rating != null ? `Rated ${h.rating}/5 — “${h.feedback}”` : 'Current version' }),
      )));
      body.append(el('details', { class: 'history' }, el('summary', { textContent: `Iteration history (${versions} versions)` }), ol));
    }
    list.append(el('div', { class: `stmt ${accepted ? 'accepted' : ''} ${isCur ? 'current' : ''}` },
      el('div', { class: 'stmt-head' }, el('span', { textContent: `Statement ${i + 1}` }), el('span', { class: 'badge', textContent: badge })),
      body,
    ));
  });
}

function render() {
  $('resume').value = state.resume;
  $('job_description').value = state.jobDescription;
  $('gen-control').disabled = !!busy.control;
  $('gen-control').hidden = !!state.controlProfile;
  $('resume').readOnly = $('job_description').readOnly = !!state.controlProfile;
  $('control-block').hidden = !state.controlProfile;
  $('control_profile').textContent = state.controlProfile || '';
  $('regen-control').hidden = state.reviewSubmitted;
  $('regen-control').disabled = !!busy.control;
  if (document.activeElement !== $('control_feedback')) $('control_feedback').value = state.controlFeedback;
  if (document.activeElement !== $('profile_changes')) $('profile_changes').value = state.profileChanges;
  $('submit-review').disabled = !!busy.statements;
  $('submit-review').textContent = state.reviewSubmitted ? 'Update review' : 'Save review & continue to statements';

  $('p3').hidden = !state.reviewSubmitted;
  const anyRefined = state.items.some((it) => it.history.length > 1 || it.accepted != null);
  $('regen-statements').hidden = !state.experienceStatements || anyRefined;
  $('regen-statements').disabled = !!busy.statements;
  if (!state.experienceStatements && state.reviewSubmitted && !busy.statements && !$('p2-status').textContent)
    setStatus('p2-status', 'Statements not generated yet.');
  if (state.reviewSubmitted && !state.experienceStatements && !busy.statements) {
    $('regen-statements').hidden = false; $('regen-statements').textContent = 'Generate statements';
  } else $('regen-statements').textContent = 'Regenerate all three statements';
  renderStatements();

  const allAccepted = state.acceptedStatements.length === 3;
  $('p4').hidden = !allAccepted;
  $('regen-aligned').hidden = !allAccepted || busy.aligned;
  $('regen-aligned').textContent = state.alignedProfile ? 'Regenerate aligned profile' : 'Generate aligned profile';
  renderComparison();

  const step = allAccepted ? 4 : state.reviewSubmitted ? 3 : 1;
  for (const li of $('stepper').children) {
    const s = Number(li.dataset.step);
    li.classList.toggle('active', s === step);
    li.classList.toggle('done', s < step);
  }
}

// ---- Wiring ----
$('gen-control').onclick = runControlProfile;
$('regen-control').onclick = runControlProfile;
$('submit-review').onclick = submitReview;
$('regen-statements').onclick = runExperienceStatements;
$('regen-aligned').onclick = runAlignedProfile;
$('show-diff').onchange = renderComparison;
$('control_feedback').oninput = (e) => { state.controlFeedback = e.target.value; save(); };
$('profile_changes').oninput = (e) => { state.profileChanges = e.target.value; save(); };
$('resume').oninput = (e) => { state.resume = e.target.value; save(); };
$('job_description').oninput = (e) => { state.jobDescription = e.target.value; save(); };
$('resume-file').onchange = async (e) => {
  const f = e.target.files[0];
  if (f) { state.resume = (await f.text()).trim(); save(); render(); }
};
$('reset').onclick = () => {
  if (!confirm('Discard everything and start over?')) return;
  state = empty(); for (const k in drafts) delete drafts[k]; save();
  for (const id of ['p1-status', 'review-status', 'p2-status', 'p4-status']) setStatus(id, '');
  render();
};
for (const b of document.querySelectorAll('.copy'))
  b.onclick = () => navigator.clipboard.writeText($(b.dataset.target).textContent);

render();
