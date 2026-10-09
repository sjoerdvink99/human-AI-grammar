// Questionnaire Co-Designer — frontend. Names follow the design's identifiers.
import { CONTEXT_FIELDS, QUESTION_TYPES, QUALITY_CRITERIA, emptyContext, newQuestionId } from '/lib/schemas.js';
import { composeDraftPrompt, topicDistribution, DEFAULT_DESIGN_GUIDANCE } from '/lib/tools.js';

const STORAGE_KEY = 'qcd-state-v1';
const TYPE_LABELS = { single_choice: 'Single choice', multiple_choice: 'Multiple choice', likert: 'Likert scale', rating: 'Rating', open_ended: 'Open-ended' };
const CHOICE_TYPES = ['single_choice', 'multiple_choice', 'likert', 'rating'];

const EXAMPLE_CONTEXT = {
  title: 'Remote work and wellbeing',
  objective: 'Understand how hybrid and remote work arrangements affect employee wellbeing and perceived productivity.',
  targetPopulation: 'Office employees at mid-sized companies (50-500 staff) in the Netherlands who work remotely at least one day per week.',
  researchQuestions: '1. How do remote days relate to self-reported stress?\n2. Which home-office conditions are associated with productivity?\n3. What support do employees want from employers?',
  constraints: 'Online survey, max 10 minutes (about 15 questions), English.',
  notes: '',
};

// ---------------- state ----------------
const blank = () => ({
  projectContext: emptyContext(),          // project_context
  contextSuggestions: [],                  // context_suggestions*
  designGuidance: DEFAULT_DESIGN_GUIDANCE, // design_guidance
  questionnaire: null,                     // questionnaire (current version)
  history: [],                             // questionnaire versions [{label, at, questionnaire}]
  selectedQuestionId: null,
  assist: null,                            // current assistant flow (processes 4,5,6/7,10,11)
  topics: [],                              // topics*
  topicAssignments: [],                    // topic_assignments*
  topicsEdited: false,                     // topics_2 differs from what assignments were made with
  analyzedVersion: null,
  tab: 'assist',
});

let state = load() || blank();
const busy = new Set();

function load() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
}
function save() {
  const { ...persist } = state;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(persist));
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function toast(msg, kind = 'info') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `show ${kind}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = ''), 4000);
}

async function api(op, body, key = op) {
  busy.add(key);
  renderAll();
  try {
    const res = await fetch(`/api/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  } catch (e) {
    toast(`${op} failed: ${e.message}`, 'error');
    throw e;
  } finally {
    busy.delete(key);
  }
}
const spinner = (key, label) => (busy.has(key) ? `<div class="loading"><span class="spin"></span>${esc(label)}</div>` : '');

// ---------------- questionnaire versions (questionnaire_1 -> questionnaire_2) ----------------
function commit(label) {
  state.history.push({ label, at: Date.now(), questionnaire: clone(state.questionnaire) });
  if (state.history.length > 100) state.history.shift();
  save();
  renderHeader();
}
function revertTo(index) {
  const v = state.history[index];
  if (!v) return;
  state.questionnaire = clone(v.questionnaire);
  commit(`Reverted to v${index + 1}`);
  renderAll();
}
const qIndex = (id) => state.questionnaire?.questions.findIndex((q) => q.id === id) ?? -1;
const getQ = (id) => state.questionnaire?.questions.find((q) => q.id === id);

// ---------------- header ----------------
function renderHeader() {
  const h = state.history;
  $('#version-info').textContent = state.questionnaire ? `v${h.length} · ${h.at(-1)?.label || ''}` : '';
  $('#undo-btn').disabled = h.length < 2;
  $('#history-select').innerHTML = `<option value="">History…</option>` +
    h.map((v, i) => `<option value="${i}">v${i + 1} — ${esc(v.label)} (${new Date(v.at).toLocaleTimeString()})</option>`).reverse().join('');
  $('#history-select').disabled = h.length < 2;
}

// ---------------- Process 1 + 2: context panel ----------------
function renderContext() {
  const ctx = state.projectContext;
  const draftPrompt = composeDraftPrompt(ctx, state.designGuidance); // tool_1 compose (live preview)
  const hasContext = Object.values(ctx).some((v) => v.trim());
  $('#context-panel').innerHTML = `
    <div class="panel-head"><h2>Project context</h2>
      <button class="link" id="example-btn">Load example</button></div>
    <form id="context-form" class="stack">
      ${CONTEXT_FIELDS.map((f) => `
        <label class="field"><span>${esc(f.label)}</span>
          ${f.multiline
            ? `<textarea data-ctx="${f.id}" rows="${f.id === 'researchQuestions' ? 4 : 2}">${esc(ctx[f.id])}</textarea>`
            : `<input data-ctx="${f.id}" value="${esc(ctx[f.id])}" />`}
        </label>`).join('')}
    </form>
    <div class="card suggestions">
      <div class="row between">
        <strong>Context suggestions</strong>
        <button id="suggest-context-btn" class="secondary" ${!hasContext || busy.has('suggestContext') ? 'disabled' : ''}>
          ${state.contextSuggestions.length ? 'Suggest again' : 'Suggest improvements'}</button>
      </div>
      ${spinner('suggestContext', 'Reviewing your context…')}
      ${state.contextSuggestions.length ? `<ul class="suggestion-list">${state.contextSuggestions.map((s, i) => `
        <li><span>${esc(s)}</span><button class="icon" data-dismiss-suggestion="${i}" title="Dismiss">×</button></li>`).join('')}</ul>
        <p class="hint">Edit the fields above to address these, then ask again.</p>`
        : `<p class="hint">${hasContext ? 'Ask the assistant what is missing from your context.' : 'Describe your project first.'}</p>`}
    </div>
    <details class="card">
      <summary><strong>Design guidance</strong></summary>
      <textarea id="guidance-input" rows="9">${esc(state.designGuidance)}</textarea>
      <button class="link" id="guidance-reset">Restore default</button>
    </details>
    <details class="card">
      <summary><strong>Draft prompt</strong> <span class="muted">(composed from context + guidance)</span></summary>
      <pre id="draft-prompt" class="prompt">${esc(draftPrompt)}</pre>
    </details>
    <button id="generate-btn" class="primary block" ${!hasContext || busy.has('generateQuestionnaire') ? 'disabled' : ''}>
      ${state.questionnaire ? 'Regenerate questionnaire' : 'Generate questionnaire'}</button>
    ${spinner('generateQuestionnaire', 'Drafting questionnaire (this can take a minute)…')}
  `;
}

function onContextInput(e) {
  const f = e.target.dataset.ctx;
  if (f) {
    state.projectContext[f] = e.target.value;
  } else if (e.target.id === 'guidance-input') {
    state.designGuidance = e.target.value;
  } else return;
  save();
  $('#draft-prompt').textContent = composeDraftPrompt(state.projectContext, state.designGuidance);
  const has = Object.values(state.projectContext).some((v) => v.trim());
  $('#generate-btn').disabled = !has || busy.has('generateQuestionnaire');
  $('#suggest-context-btn').disabled = !has || busy.has('suggestContext');
}

async function suggestContext() {
  const { contextSuggestions } = await api('suggestContext', { projectContext: state.projectContext });
  state.contextSuggestions = contextSuggestions;
  save(); renderAll();
}

async function generateQuestionnaire() {
  if (state.questionnaire && !confirm('Replace the current questionnaire with a newly generated one? (Earlier versions stay in History.)')) return;
  const draftPrompt = composeDraftPrompt(state.projectContext, state.designGuidance); // tool_1 compose
  try {
    const { questionnaire } = await api('generateQuestionnaire', { draftPrompt });
    state.questionnaire = questionnaire;
    state.assist = null; state.selectedQuestionId = null;
    state.topics = []; state.topicAssignments = []; state.topicsEdited = false;
    commit('Generated');
  } finally { renderAll(); }
}

// ---------------- Process 3: questionnaire editor ----------------
function topicTags(qid) {
  const a = state.topicAssignments.find((x) => x.questionId === qid);
  return a?.topics.length ? `<div class="tags">${a.topics.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : '';
}

function isTarget(qid, part, optionIndex) {
  const t = state.assist?.target;
  if (!t || t.questionId !== qid) return false;
  if (part === 'card') return true;
  return t.part === part && (part !== 'option' || t.optionIndex === optionIndex);
}

function renderQuestion(q, i) {
  const selected = state.selectedQuestionId === q.id;
  const targeted = isTarget(q.id, 'card');
  return `
  <article class="question ${selected ? 'selected' : ''} ${targeted ? 'targeted' : ''}" data-qid="${q.id}">
    <div class="q-head">
      <span class="q-num">Q${i + 1}</span>
      <select data-field="type" aria-label="Question type">${QUESTION_TYPES.map((t) => `<option value="${t}" ${t === q.type ? 'selected' : ''}>${TYPE_LABELS[t]}</option>`).join('')}</select>
      <span class="grow"></span>
      <button class="icon" data-act="up" title="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button class="icon" data-act="down" title="Move down" ${i === state.questionnaire.questions.length - 1 ? 'disabled' : ''}>↓</button>
      <button class="icon danger" data-act="delete" title="Delete question">🗑</button>
    </div>
    <textarea class="q-text ${isTarget(q.id, 'question') ? 'hl' : ''}" data-field="text" rows="2" aria-label="Question text">${esc(q.text)}</textarea>
    ${CHOICE_TYPES.includes(q.type) ? `
      <ul class="options">${q.options.map((o, oi) => `
        <li class="${isTarget(q.id, 'option', oi) ? 'hl' : ''}">
          <span class="bullet">${q.type === 'multiple_choice' ? '☐' : '○'}</span>
          <input data-option="${oi}" value="${esc(o)}" aria-label="Option ${oi + 1}" />
          <button class="icon" data-act="reword-option" data-oi="${oi}" title="Suggest rewordings for this option">✎</button>
          <button class="icon" data-act="remove-option" data-oi="${oi}" title="Remove option">×</button>
        </li>`).join('')}
      </ul>
      <button class="link" data-act="add-option">+ Add option</button>` : '<p class="muted small">Free-text answer</p>'}
    ${topicTags(q.id)}
    <div class="q-actions">
      <button class="secondary small" data-act="reword">Reword</button>
      <button class="secondary small" data-act="custom-reword">Reword with request…</button>
      <button class="secondary small" data-act="check">Check quality</button>
    </div>
  </article>`;
}

function renderQuestionnaire() {
  const qn = state.questionnaire;
  const el = $('#questionnaire-panel');
  if (!qn) {
    el.innerHTML = `<div class="empty"><h2>No questionnaire yet</h2>
      <p>Describe your project on the left, optionally ask for context suggestions, then generate a first draft.</p>
      ${spinner('generateQuestionnaire', 'Drafting questionnaire…')}</div>`;
    return;
  }
  el.innerHTML = `
    <input class="qn-title" data-meta="title" value="${esc(qn.title)}" aria-label="Questionnaire title" />
    <textarea class="qn-intro" data-meta="introduction" rows="2" aria-label="Introduction">${esc(qn.introduction)}</textarea>
    <div class="muted small">${qn.questions.length} questions · click a question to select it</div>
    <div id="question-list">${qn.questions.map(renderQuestion).join('')}</div>
    <button class="secondary block" data-act="add-question">+ Add question</button>`;
}

function onQuestionnaireInput(e) {
  const qn = state.questionnaire;
  if (!qn) return;
  const t = e.target;
  if (t.dataset.meta) { qn[t.dataset.meta] = t.value; save(); return; }
  const card = t.closest('.question');
  if (!card) return;
  const q = getQ(card.dataset.qid);
  if (t.dataset.field === 'text') q.text = t.value;
  else if (t.dataset.option != null) q.options[Number(t.dataset.option)] = t.value;
  else return;
  save();
}

function onQuestionnaireChange(e) {
  const qn = state.questionnaire;
  if (!qn) return;
  const t = e.target;
  if (t.dataset.meta) return commit(`Edited ${t.dataset.meta}`);
  const card = t.closest('.question');
  if (!card) return;
  const q = getQ(card.dataset.qid);
  const n = qIndex(q.id) + 1;
  if (t.dataset.field === 'type') {
    q.type = t.value;
    if (q.type === 'open_ended') q.options = [];
    else if (q.options.length === 0) q.options = q.type === 'rating' ? ['1', '2', '3', '4', '5'] : ['Option 1', 'Option 2'];
    commit(`Changed Q${n} type`);
    renderQuestionnaire();
  } else if (t.dataset.field === 'text') commit(`Edited Q${n}`);
  else if (t.dataset.option != null) commit(`Edited Q${n} option`);
}

function onQuestionnaireClick(e) {
  const qn = state.questionnaire;
  if (!qn) return;
  const btn = e.target.closest('[data-act]');
  const card = e.target.closest('.question');
  if (btn?.dataset.act === 'add-question') {
    const q = { id: newQuestionId(), text: 'New question', type: 'single_choice', options: ['Option 1', 'Option 2'] };
    qn.questions.push(q);
    state.selectedQuestionId = q.id;
    commit(`Added Q${qn.questions.length}`);
    return renderAll();
  }
  if (!card) return;
  const q = getQ(card.dataset.qid);
  const i = qIndex(q.id);
  if (state.selectedQuestionId !== q.id) {
    state.selectedQuestionId = q.id;
    document.querySelectorAll('.question.selected').forEach((c) => c.classList.remove('selected'));
    card.classList.add('selected');
  }
  if (!btn) return;
  switch (btn.dataset.act) {
    case 'up': case 'down': {
      const j = btn.dataset.act === 'up' ? i - 1 : i + 1;
      [qn.questions[i], qn.questions[j]] = [qn.questions[j], qn.questions[i]];
      commit(`Moved Q${i + 1}`); return renderQuestionnaire();
    }
    case 'delete':
      if (!confirm(`Delete Q${i + 1}?`)) return;
      qn.questions.splice(i, 1);
      if (state.assist?.target?.questionId === q.id) state.assist = null;
      commit(`Deleted Q${i + 1}`); return renderAll();
    case 'add-option':
      q.options.push(`Option ${q.options.length + 1}`);
      commit(`Added option to Q${i + 1}`); return renderQuestionnaire();
    case 'remove-option':
      q.options.splice(Number(btn.dataset.oi), 1);
      commit(`Removed option from Q${i + 1}`); return renderQuestionnaire();
    case 'reword': return startReword({ questionId: q.id, part: 'question', optionIndex: null, text: q.text });
    case 'reword-option': {
      const oi = Number(btn.dataset.oi);
      return startReword({ questionId: q.id, part: 'option', optionIndex: oi, text: q.options[oi] });
    }
    case 'custom-reword': return startCustomReword({ questionId: q.id, part: 'question', optionIndex: null, text: q.text });
    case 'check': return startQualityCheck({ questionId: q.id, text: q.text, type: q.type, options: [...q.options] });
  }
}

// ---------------- Assistant flows ----------------
function openAssist(assist) {
  state.assist = assist;
  state.tab = 'assist';
  renderAll();
}
const targetLabel = (t) => {
  const n = qIndex(t.questionId) + 1;
  return t.part === 'option' ? `Q${n}, option ${t.optionIndex + 1}` : `Q${n}`;
};

// Process 4: [human select] reword_target -> [model_2 generate]~ rewordings*
async function startReword(target) {
  openAssist({ kind: 'reword', target, rewordings: [], chosen: null, chosenText: '' });
  await runReword();
}
// Process 5: [human select] custom_reword_target -> [human specify] reword_request
function startCustomReword(target) {
  openAssist({ kind: 'customReword', target, request: '', rewordings: [], chosen: null, chosenText: '' });
  setTimeout(() => $('#reword-request')?.focus(), 0);
}
async function runReword() {
  const a = state.assist;
  const body = { questionnaire: state.questionnaire, projectContext: state.projectContext, target: a.target };
  if (a.kind === 'customReword') {
    if (!a.request.trim()) return toast('Describe how the text should change first.');
    body.request = a.request;
  }
  a.rewordings = []; a.chosen = null;
  try {
    const { rewordings } = await api('rewordOptions', body, 'reword');
    if (state.assist === a) a.rewordings = rewordings;
  } finally { renderAll(); }
}
// [human modify] chosen_rewording -> questionnaire_2
function applyRewording() {
  const a = state.assist;
  const q = getQ(a.target.questionId);
  if (!q) return toast('That question no longer exists.', 'error');
  const text = a.chosenText.trim();
  if (!text) return;
  if (a.target.part === 'option') q.options[a.target.optionIndex] = text;
  else q.text = text;
  commit(`Reworded ${targetLabel(a.target)}${a.kind === 'customReword' ? ' (request)' : ''}`);
  toast('Rewording applied.');
  state.assist = { ...a, target: { ...a.target, text }, rewordings: [], chosen: null, chosenText: '', applied: true };
  renderAll();
}

function renderTarget(t) {
  const q = getQ(t.questionId);
  return `<div class="target"><span class="muted small">Selected: ${esc(targetLabel(t))}</span><blockquote>${esc(t.part === 'option' ? q?.options[t.optionIndex] : q?.text)}</blockquote></div>`;
}

function renderRewordFlow(a) {
  const custom = a.kind === 'customReword';
  return `
    <h3>${custom ? 'Reword with request' : 'Reword'}</h3>
    ${renderTarget(a.target)}
    ${custom ? `
      <label class="field"><span>How should it change?</span>
        <textarea id="reword-request" rows="2" placeholder="e.g. simpler words for teenagers, more neutral, shorter…">${esc(a.request)}</textarea></label>
      <button class="primary" data-assist="run-reword" ${busy.has('reword') ? 'disabled' : ''}>Suggest rewordings</button>` : ''}
    ${spinner('reword', 'Generating alternatives…')}
    ${a.applied && !a.rewordings.length ? '<p class="ok">Applied. You can request more alternatives.</p>' : ''}
    ${a.rewordings.length ? `
      <p class="muted small">Pick one, edit it if needed, then apply.</p>
      <div class="choices">${a.rewordings.map((r, i) => `
        <label class="choice ${a.chosen === i ? 'chosen' : ''}"><input type="radio" name="rw" data-choose="${i}" ${a.chosen === i ? 'checked' : ''}/> <span>${esc(r)}</span></label>`).join('')}
      </div>` : ''}
    ${a.chosen != null ? `
      <label class="field"><span>Chosen rewording (editable)</span><textarea id="chosen-text" rows="2">${esc(a.chosenText)}</textarea></label>
      <button class="primary" data-assist="apply-rewording">Apply to ${esc(targetLabel(a.target))}</button>` : ''}
    ${!custom || a.rewordings.length ? `<button class="link" data-assist="run-reword" ${busy.has('reword') ? 'disabled' : ''}>↻ Regenerate</button>` : ''}`;
}

// Process 6: [human select] check_target -> [model_2 evaluate]~ -> [model_2 modify]~
async function startQualityCheck(target) {
  openAssist({ kind: 'quality', target, qualityChecks: null, rawRationales: [], rationales: [], checkRewordings: [], chosen: null, chosenQuestion: null });
  const a = state.assist;
  try {
    const out = await api('checkQuality', { questionnaire: state.questionnaire, target }, 'checkQuality');
    if (state.assist === a) Object.assign(a, out);
  } finally { renderAll(); }
}
// Process 7: [model_1 generate]~ check_rewordings*
async function fixFromChecks() {
  const a = state.assist;
  a.checkRewordings = []; a.chosen = null;
  try {
    const { checkRewordings } = await api('fixFromChecks', {
      questionnaire: state.questionnaire, target: a.target, qualityChecks: a.qualityChecks, rationales: a.rationales,
    });
    if (state.assist === a) a.checkRewordings = checkRewordings;
  } finally { renderAll(); }
}
function applyCheckRewording() {
  const a = state.assist;
  const i = qIndex(a.target.questionId);
  if (i < 0) return toast('That question no longer exists.', 'error');
  const nq = sanitizeQuestion(a.chosenQuestion, a.target.questionId);
  if (!nq) return toast('Question text and at least two options are required.', 'error');
  state.questionnaire.questions[i] = nq;
  commit(`Fixed Q${i + 1} after quality check`);
  toast('Revised question applied. Run the check again to verify.');
  state.assist = { ...a, checkRewordings: [], chosen: null, chosenQuestion: null, applied: true };
  renderAll();
}

function sanitizeQuestion(q, id) {
  const text = (q.text || '').trim();
  const options = q.type === 'open_ended' ? [] : q.options.map((o) => o.trim()).filter(Boolean);
  if (!text || (CHOICE_TYPES.includes(q.type) && options.length < 2)) return null;
  return { id, text, type: q.type, options };
}

function renderQuestionPreview(q) {
  return `<div class="qpreview"><div><span class="pill">${TYPE_LABELS[q.type]}</span> ${esc(q.text)}</div>
    ${q.options?.length ? `<ul>${q.options.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}</div>`;
}

// editable question form used for chosen_check_rewording / chosen_addition
function renderQuestionForm(q) {
  return `<div class="qform">
    <label class="field"><span>Question</span><textarea data-qf="text" rows="2">${esc(q.text)}</textarea></label>
    <label class="field"><span>Type</span><select data-qf="type">${QUESTION_TYPES.map((t) => `<option value="${t}" ${t === q.type ? 'selected' : ''}>${TYPE_LABELS[t]}</option>`).join('')}</select></label>
    ${q.type !== 'open_ended' ? `<label class="field"><span>Options (one per line)</span><textarea data-qf="options" rows="${Math.max(3, q.options.length)}">${esc(q.options.join('\n'))}</textarea></label>` : ''}
  </div>`;
}

function renderQualityFlow(a) {
  const qc = a.qualityChecks;
  const rat = new Map(a.rationales.map((r) => [r.criterion, r.rationale]));
  const failed = qc?.checks.filter((c) => !c.passed) || [];
  return `
    <h3>Quality check</h3>
    ${renderTarget({ ...a.target, part: 'question' })}
    ${spinner('checkQuality', 'Checking question quality…')}
    ${qc ? `
      <p class="summary">${esc(qc.summary)}</p>
      <ul class="checks">${qc.checks.map((c) => `
        <li class="${c.passed ? 'pass' : c.severity}">
          <span class="badge">${c.passed ? '✓' : c.severity === 'major' ? '✗' : '!'}</span>
          <div><strong>${esc(c.label)}</strong>${!c.passed ? `<p>${esc(rat.get(c.criterion) || '')}</p>` : ''}</div>
        </li>`).join('')}</ul>
      ${a.rawRationales.length ? `<details class="small"><summary>Raw rationales (before simplification)</summary>
        <ul>${a.rawRationales.map((r) => `<li><strong>${esc(r.criterion)}</strong>: ${esc(r.rationale)}</li>`).join('')}</ul></details>` : ''}
      ${failed.length ? `<button class="primary" data-assist="fix" ${busy.has('fixFromChecks') ? 'disabled' : ''}>Suggest fixes</button>`
        : '<p class="ok">No issues found.</p>'}
      <button class="link" data-assist="recheck">↻ Check again</button>
    ` : ''}
    ${spinner('fixFromChecks', 'Writing revised versions…')}
    ${a.applied && !a.checkRewordings.length ? '<p class="ok">Revision applied.</p>' : ''}
    ${a.checkRewordings.length ? `
      <p class="muted small">Pick a revision, edit it if needed, then apply.</p>
      <div class="choices">${a.checkRewordings.map((r, i) => `
        <label class="choice ${a.chosen === i ? 'chosen' : ''}"><input type="radio" name="cr" data-choose="${i}" ${a.chosen === i ? 'checked' : ''}/>
          <div>${renderQuestionPreview(r)}
            <div class="tags">${r.addresses.map((x) => `<span class="tag ok">fixes ${esc(QUALITY_CRITERIA.find((c) => c.id === x)?.label || x)}</span>`).join('')}</div>
            <p class="muted small">${esc(r.explanation)}</p></div></label>`).join('')}
      </div>` : ''}
    ${a.chosenQuestion ? `${renderQuestionForm(a.chosenQuestion)}
      <button class="primary" data-assist="apply-check">Replace ${esc(targetLabel({ ...a.target, part: 'question' }))}</button>` : ''}`;
}

// Process 10: [human select] addition_topic -> [model_1 generate]~ addition_suggestions*
async function startAddition(topic) {
  openAssist({ kind: 'addition', topic, suggestions: [], chosen: null, chosenQuestion: null, position: state.questionnaire.questions.length });
  const a = state.assist;
  try {
    const { additionSuggestions } = await api('suggestAdditions', {
      projectContext: state.projectContext, questionnaire: state.questionnaire, topicAssignments: state.topicAssignments, topic,
    }, 'suggestAdditions');
    if (state.assist === a) a.suggestions = additionSuggestions;
  } finally { renderAll(); }
}
function applyAddition() {
  const a = state.assist;
  const nq = sanitizeQuestion(a.chosenQuestion, a.chosenQuestion.id);
  if (!nq) return toast('Question text and at least two options are required.', 'error');
  state.questionnaire.questions.splice(a.position, 0, nq);
  // the new question is about the selected topic
  state.topicAssignments.push({ questionId: nq.id, topics: [a.topic] });
  commit(`Added Q${a.position + 1} (${a.topic})`);
  a.suggestions = a.suggestions.filter((_, i) => i !== a.chosen);
  a.chosen = null; a.chosenQuestion = null; a.position = state.questionnaire.questions.length;
  state.selectedQuestionId = nq.id;
  toast('Question added.');
  renderAll();
}
function renderAdditionFlow(a) {
  const qs = state.questionnaire.questions;
  return `
    <h3>Add questions · <span class="tag">${esc(a.topic)}</span></h3>
    ${spinner('suggestAdditions', 'Proposing new questions…')}
    ${a.suggestions.length ? `<div class="choices">${a.suggestions.map((s, i) => `
      <label class="choice ${a.chosen === i ? 'chosen' : ''}"><input type="radio" name="add" data-choose="${i}" ${a.chosen === i ? 'checked' : ''}/>
        <div>${renderQuestionPreview(s)}<p class="muted small">${esc(s.rationale)}</p></div></label>`).join('')}</div>`
      : !busy.has('suggestAdditions') ? '<p class="muted">No more suggestions.</p>' : ''}
    ${a.chosenQuestion ? `${renderQuestionForm(a.chosenQuestion)}
      <label class="field"><span>Insert position</span><select id="insert-position">
        ${qs.map((q, i) => `<option value="${i}" ${a.position === i ? 'selected' : ''}>Before Q${i + 1}: ${esc(q.text.slice(0, 40))}</option>`).join('')}
        <option value="${qs.length}" ${a.position === qs.length ? 'selected' : ''}>At the end</option></select></label>
      <button class="primary" data-assist="apply-addition">Insert question</button>` : ''}
    <button class="link" data-assist="rerun-addition" ${busy.has('suggestAdditions') ? 'disabled' : ''}>↻ Regenerate</button>`;
}

// Process 11: [human select] deletion_topic -> [model_1 evaluate]~ deletion_suggestions*
async function startDeletion(topic) {
  openAssist({ kind: 'deletion', topic, suggestions: null, chosen: null });
  const a = state.assist;
  try {
    const { deletionSuggestions } = await api('suggestDeletions', {
      projectContext: state.projectContext, questionnaire: state.questionnaire, topicAssignments: state.topicAssignments, topic,
    }, 'suggestDeletions');
    if (state.assist === a) a.suggestions = deletionSuggestions;
  } finally { renderAll(); }
}
function applyDeletion() {
  const a = state.assist;
  const s = a.suggestions[a.chosen];
  const i = qIndex(s.questionId);
  if (i >= 0) {
    state.questionnaire.questions.splice(i, 1);
    state.topicAssignments = state.topicAssignments.filter((x) => x.questionId !== s.questionId);
    commit(`Removed Q${i + 1} (${a.topic})`);
    toast('Question removed. Use Undo to restore it.');
  }
  a.suggestions = a.suggestions.filter((_, k) => k !== a.chosen);
  a.chosen = null;
  renderAll();
}
function renderDeletionFlow(a) {
  const live = (a.suggestions || []).filter((s) => getQ(s.questionId));
  a.suggestions && (a.suggestions = live);
  return `
    <h3>Shorten · <span class="tag">${esc(a.topic)}</span></h3>
    ${spinner('suggestDeletions', 'Looking for removable questions…')}
    ${a.suggestions && !live.length ? '<p class="ok">No questions in this topic are suggested for removal.</p>' : ''}
    ${live.length ? `<div class="choices">${live.map((s, i) => {
      const q = getQ(s.questionId);
      return `<label class="choice ${a.chosen === i ? 'chosen' : ''}"><input type="radio" name="del" data-choose="${i}" ${a.chosen === i ? 'checked' : ''}/>
        <div><strong>Q${qIndex(q.id) + 1}</strong> ${esc(q.text)}<p class="muted small">${esc(s.reason)}</p></div></label>`;
    }).join('')}</div>` : ''}
    ${a.chosen != null ? `<button class="primary danger" data-assist="apply-deletion">Remove Q${qIndex(live[a.chosen].questionId) + 1}</button>` : ''}
    <button class="link" data-assist="rerun-deletion" ${busy.has('suggestDeletions') ? 'disabled' : ''}>↻ Re-evaluate</button>`;
}

function renderAssist() {
  const a = state.assist;
  const el = $('#assist-tab');
  if (!a || !state.questionnaire) {
    el.innerHTML = `<div class="empty small"><p>Select a question and choose <b>Reword</b>, <b>Reword with request…</b> or <b>Check quality</b>.</p>
      <p>Use <b>Topic coverage</b> to find gaps, add questions, or shorten the survey.</p></div>`;
    return;
  }
  const body = { reword: renderRewordFlow, customReword: renderRewordFlow, quality: renderQualityFlow, addition: renderAdditionFlow, deletion: renderDeletionFlow }[a.kind](a);
  el.innerHTML = `<div class="assist">${body}<button class="link muted close" data-assist="close">Close</button></div>`;
}

function onAssistClick(e) {
  const a = state.assist;
  const btn = e.target.closest('[data-assist]');
  if (!btn || !a) return;
  switch (btn.dataset.assist) {
    case 'close': state.assist = null; return renderAll();
    case 'run-reword': return runReword();
    case 'apply-rewording': return applyRewording();
    case 'recheck': return startQualityCheck({ ...a.target, text: getQ(a.target.questionId)?.text });
    case 'fix': return fixFromChecks();
    case 'apply-check': return applyCheckRewording();
    case 'rerun-addition': return startAddition(a.topic);
    case 'apply-addition': return applyAddition();
    case 'rerun-deletion': return startDeletion(a.topic);
    case 'apply-deletion': return applyDeletion();
  }
}
function onAssistChange(e) {
  const a = state.assist;
  if (!a) return;
  const t = e.target;
  if (t.dataset.choose != null) {
    const i = Number(t.dataset.choose);
    a.chosen = i;
    if (a.kind === 'reword' || a.kind === 'customReword') a.chosenText = a.rewordings[i];
    if (a.kind === 'quality') a.chosenQuestion = clone(a.checkRewordings[i]);
    if (a.kind === 'addition') a.chosenQuestion = clone(a.suggestions[i]);
    renderAssist();
  } else if (t.id === 'insert-position') a.position = Number(t.value);
  else if (t.dataset.qf === 'type') {
    a.chosenQuestion.type = t.value;
    if (t.value === 'open_ended') a.chosenQuestion.options = [];
    renderAssist();
  }
}
function onAssistInput(e) {
  const a = state.assist;
  if (!a) return;
  const t = e.target;
  if (t.id === 'reword-request') a.request = t.value;
  else if (t.id === 'chosen-text') a.chosenText = t.value;
  else if (t.dataset.qf === 'text') a.chosenQuestion.text = t.value;
  else if (t.dataset.qf === 'options') a.chosenQuestion.options = t.value.split('\n');
}

// ---------------- Process 8 + 9: topics ----------------
async function analyzeTopics() {
  try {
    const { topics } = await api('generateTopics', { projectContext: state.projectContext, questionnaire: state.questionnaire }, 'topics');
    state.topics = topics;
    state.topicAssignments = [];
    await assignTopics();
  } finally { renderAll(); }
}
async function assignTopics() {
  try {
    const { topicAssignments } = await api('assignTopics', { questionnaire: state.questionnaire, topics: state.topics }, 'topics');
    state.topicAssignments = topicAssignments;
    state.topicsEdited = false;
    state.analyzedVersion = state.history.length;
    save();
  } finally { renderAll(); }
}

function renderTopics() {
  const el = $('#topics-tab');
  if (!state.questionnaire) { el.innerHTML = '<div class="empty small"><p>Generate a questionnaire first.</p></div>'; return; }
  const has = state.topics.length > 0;
  const unassigned = state.questionnaire.questions.filter((q) => !state.topicAssignments.find((a) => a.questionId === q.id && a.topics.length));
  const changedSince = has && state.analyzedVersion != null && state.history.length !== state.analyzedVersion;
  const selected = state.selectedTopic;
  el.innerHTML = `
    <div class="row between"><h3>Topic coverage</h3>
      <button class="secondary" id="analyze-btn" ${busy.has('topics') ? 'disabled' : ''}>${has ? 'Re-analyze' : 'Analyze topics'}</button></div>
    ${spinner('topics', 'Identifying topics and assigning questions…')}
    ${busy.has('topics') ? '' : !has ? '<p class="muted">Find which topics your survey should cover and how many questions address each.</p>' : `
      ${state.topicsEdited ? `<div class="notice">Topics edited. <button class="link" id="reassign-btn">Re-assign questions</button> to update the chart.</div>`
        : changedSince ? `<div class="notice muted">Questionnaire changed since analysis. <button class="link" id="reassign-btn">Re-assign</button></div>` : ''}
      <div class="chart ${state.topicsEdited ? 'stale' : ''}">${topicDistribution(state.topics, state.topicAssignments)}</div>
      ${unassigned.length ? `<p class="muted small">${unassigned.length} question(s) without a topic: ${unassigned.map((q) => `Q${qIndex(q.id) + 1}`).join(', ')}</p>` : ''}
      <p class="muted small">Click a topic to add or remove questions for it.</p>
      ${selected && state.topics.includes(selected) ? `
        <div class="card topic-actions"><strong>${esc(selected)}</strong>
          <div class="row">
            <button class="primary small" data-topic-act="add" ${state.topicsEdited ? 'disabled title="Re-assign first"' : ''}>+ Suggest questions</button>
            <button class="secondary small" data-topic-act="delete" ${state.topicsEdited ? 'disabled title="Re-assign first"' : ''}>− Suggest removals</button>
          </div></div>` : ''}
      <h4>Topics <span class="muted small">(editable)</span></h4>
      <ul class="topic-list">${state.topics.map((t, i) => `
        <li class="${selected === t ? 'sel' : ''}"><input data-topic="${i}" value="${esc(t)}" aria-label="Topic ${i + 1}"/>
          <button class="icon" data-topic-remove="${i}" title="Remove topic">×</button></li>`).join('')}
      </ul>
      <button class="link" id="add-topic-btn">+ Add topic</button>`}`;
}

function onTopicsClick(e) {
  const t = e.target;
  if (t.closest('#analyze-btn')) return analyzeTopics();
  if (t.closest('#reassign-btn')) return assignTopics();
  const bar = t.closest('.bar');
  if (bar) { state.selectedTopic = bar.dataset.topic; return renderTopics(); }
  const li = t.closest('.topic-list li');
  if (t.dataset.topicRemove != null) { // Process 9: human modify topics
    state.topics.splice(Number(t.dataset.topicRemove), 1);
    state.topicsEdited = true; save(); return renderTopics();
  }
  if (t.id === 'add-topic-btn') {
    state.topics.push('New topic'); state.topicsEdited = true; save(); renderTopics();
    return $(`[data-topic="${state.topics.length - 1}"]`)?.select();
  }
  if (li && t.dataset.topic != null) { state.selectedTopic = state.topics[Number(t.dataset.topic)]; return; }
  const act = t.closest('[data-topic-act]');
  if (act && state.selectedTopic) {
    return act.dataset.topicAct === 'add' ? startAddition(state.selectedTopic) : startDeletion(state.selectedTopic);
  }
}
function onTopicsKey(e) {
  const bar = e.target.closest?.('.bar');
  if (bar && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); state.selectedTopic = bar.dataset.topic; renderTopics(); }
}
function onTopicsChange(e) {
  const t = e.target;
  if (t.dataset.topic == null) return;
  const v = t.value.trim();
  const i = Number(t.dataset.topic);
  if (!v || state.topics.some((x, k) => k !== i && x === v)) { t.value = state.topics[i]; return toast('Topic labels must be non-empty and unique.'); }
  if (state.selectedTopic === state.topics[i]) state.selectedTopic = v;
  state.topics[i] = v;
  state.topicsEdited = true; save(); renderTopics();
}

// ---------------- tabs, header, wiring ----------------
function renderTabs() {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  $('#assist-tab').hidden = state.tab !== 'assist';
  $('#topics-tab').hidden = state.tab !== 'topics';
}

function renderAll() {
  // keep focus/caret in a text field across re-renders where possible
  const ae = document.activeElement;
  const focusKey = ae && (ae.id || ae.dataset?.ctx);
  renderHeader(); renderContext(); renderQuestionnaire(); renderAssist(); renderTopics(); renderTabs();
  if (focusKey) {
    const el = document.getElementById(focusKey) || document.querySelector(`[data-ctx="${focusKey}"]`);
    if (el && el !== ae) { el.focus(); if (el.setSelectionRange && typeof el.value === 'string') el.setSelectionRange(el.value.length, el.value.length); }
  }
  save();
}

function init() {
  const cp = $('#context-panel');
  cp.addEventListener('input', onContextInput);
  cp.addEventListener('click', (e) => {
    if (e.target.id === 'suggest-context-btn') suggestContext();
    else if (e.target.id === 'generate-btn') generateQuestionnaire();
    else if (e.target.id === 'example-btn') { state.projectContext = { ...EXAMPLE_CONTEXT }; renderAll(); }
    else if (e.target.id === 'guidance-reset') { state.designGuidance = DEFAULT_DESIGN_GUIDANCE; renderAll(); }
    else if (e.target.dataset.dismissSuggestion != null) { state.contextSuggestions.splice(Number(e.target.dataset.dismissSuggestion), 1); renderAll(); }
  });
  const qp = $('#questionnaire-panel');
  qp.addEventListener('input', onQuestionnaireInput);
  qp.addEventListener('change', onQuestionnaireChange);
  qp.addEventListener('click', onQuestionnaireClick);
  const at = $('#assist-tab');
  at.addEventListener('click', onAssistClick);
  at.addEventListener('change', onAssistChange);
  at.addEventListener('input', onAssistInput);
  const tt = $('#topics-tab');
  tt.addEventListener('click', onTopicsClick);
  tt.addEventListener('change', onTopicsChange);
  tt.addEventListener('keydown', onTopicsKey);
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; renderTabs(); save(); }));

  $('#undo-btn').addEventListener('click', () => revertTo(state.history.length - 2));
  $('#history-select').addEventListener('change', (e) => { if (e.target.value !== '') revertTo(Number(e.target.value)); });
  $('#export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ projectContext: state.projectContext, designGuidance: state.designGuidance, questionnaire: state.questionnaire, topics: state.topics, topicAssignments: state.topicAssignments }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'questionnaire.json'; a.click();
  });
  $('#import-input').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d.questionnaire?.questions) throw new Error('missing questionnaire.questions');
      state = { ...blank(), ...d, history: [] };
      commit('Imported'); renderAll();
    } catch (err) { toast(`Import failed: ${err.message}`, 'error'); }
  });
  $('#reset-btn').addEventListener('click', () => {
    if (confirm('Start a new project? This clears the current context and questionnaire.')) { state = blank(); renderAll(); }
  });
  // A loaded state cannot be mid-request.
  if (state.assist) state.assist = null;
  renderAll();
}

init();
