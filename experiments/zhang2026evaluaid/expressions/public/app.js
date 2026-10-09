// UI for all six processes of the design. Names follow the design's identifiers.
import {
  esc, criterionColor, STANCE_COLORS,
  renderHighlightedEssay, renderEvidenceMap, renderGradingCanvas, aiSimilarity, recordFeedback,
} from './tool1.js';

const $ = (sel) => document.querySelector(sel);

let S = null; // server state: rubric_1, essays_1*, considerations_1*, evidence_spans_1*, scores_1*, ...
const ui = {
  currentEssayId: null,          // current_essay_1
  activeConsiderationId: null,   // active_consideration_1
  tab: 'score',
  similarityScores: [],          // similarity_scores_1*
  baselineBusy: false,
  comparisonBusy: false,
  fb: null,                      // process 6 working state (per current essay)
};
const freshFeedback = () => ({
  essaySnippets: [],      // essay_snippets_1*  {text,start,end}
  rubricSnippets: [],     // rubric_snippets_1*
  feedbackRequest: null,  // feedback_request_1
  retrievedPassages: null,// retrieved_passages_1*
  feedbackDrafts: null,   // feedback_drafts_1*
  feedback1: null,        // feedback_1 (chosen draft, kept unchanged)
  feedback2: '',          // feedback_2 (teacher's edit)
  busy: '',
  error: '',
});
ui.fb = freshFeedback();

// ---------------- helpers ----------------
async function api(method, url, body) {
  const r = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '');
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), err ? 6000 : 2500);
}
const essayById = (id) => S.essays.find((e) => e.id === id);
const currentEssay = () => essayById(ui.currentEssayId);
const spansFor = (id) => S.evidenceSpans[id] || [];
const spinner = (label) => `<span class="spinner"></span>${esc(label)}`;
const totalScore = (id) => {
  const sc = S.scores[id];
  if (!sc || !Object.keys(sc).length) return null;
  return Object.values(sc).reduce((a, b) => a + b, 0);
};
const maxTotal = () => S.rubric.criteria.reduce((a, c) => a + c.maxScore, 0);

// ---------------- load & poll ----------------
async function refresh() {
  S = await api('GET', '/api/state');
  if (!essayById(ui.currentEssayId)) selectEssay(S.essays[0]?.id ?? null, false);
  if (S.baselineId) {
    const r = await api('GET', '/api/similarity');
    ui.similarityScores = r.similarityScores;
  } else ui.similarityScores = [];
  renderAll();
  if (S.job.status === 'running') setTimeout(poll, 1500);
}
async function poll() {
  S = await api('GET', '/api/state');
  renderTop(); renderEssayList(); renderConsiderations(); renderCenter();
  if (S.job.status === 'running') setTimeout(poll, 1500);
  else {
    if (S.job.status === 'error') toast('Analysis failed: ' + S.job.error, true);
    else if (S.job.status === 'partial') toast('Some essays failed: ' + S.job.errors.join('; '), true);
    else toast('Analysis complete');
    renderAll();
  }
}

function renderAll() {
  renderTop(); renderEssayList(); renderConsiderations(); renderCenter(); renderTabs();
}

// ---------------- top bar ----------------
function renderTop() {
  $('#rubric-title').textContent = S.rubric ? S.rubric.title : '';
  const j = S.job;
  let msg = '';
  if (j.status === 'running') {
    msg = j.phase === 'decompose'
      ? spinner('Decomposing rubric into considerations (model_1)…')
      : spinner(`Extracting evidence (model_1): ${j.done}/${j.total} essays`);
  } else if (!S.considerations.length) msg = 'Not analyzed yet — click “Analyze essays”.';
  else {
    const n = S.essays.filter((e) => S.evidenceSpans[e.id]).length;
    msg = `${S.considerations.length} considerations · evidence for ${n}/${S.essays.length} essays`;
  }
  $('#job-status').innerHTML = msg;
  const analyzed = S.considerations.length && S.essays.every((e) => S.evidenceSpans[e.id]);
  $('#btn-analyze').textContent = analyzed ? 'Re-analyze' : 'Analyze essays';
  $('#btn-analyze').disabled = j.status === 'running';
  $('#btn-setup').disabled = j.status === 'running';
}

$('#btn-analyze').onclick = async () => {
  const analyzed = S.considerations.length && S.essays.every((e) => S.evidenceSpans[e.id]);
  if (analyzed && !confirm('Re-run decomposition and evidence extraction for all essays?')) return;
  try {
    await api('POST', '/api/analyze', { force: !!analyzed });
    ui.activeConsiderationId = null;
    S.job = { status: 'running', phase: 'decompose', done: 0, total: S.essays.length };
    renderTop();
    setTimeout(poll, 800);
  } catch (e) { toast(e.message, true); }
};

// ---------------- Process 2: [human select] current essay ----------------
function selectEssay(id, render = true) {
  if (id === ui.currentEssayId) return;
  ui.currentEssayId = id;
  ui.fb = freshFeedback();
  if (render) renderAll();
}

function renderEssayList() {
  $('#essay-list').innerHTML = S.essays.map((e) => {
    const t = totalScore(e.id);
    const nf = (S.feedback[e.id] || []).length;
    return `<li data-essay="${esc(e.id)}" class="${e.id === ui.currentEssayId ? 'active' : ''}">
      <span>${esc(e.title)}${e.author ? ` <span class="muted">· ${esc(e.author)}</span>` : ''}${e.id === S.baselineId ? '<span class="badge base">baseline</span>' : ''}</span>
      <span class="meta">${t === null ? '—' : `${t}/${maxTotal()}`}${nf ? ` · ${nf}✎` : ''}</span></li>`;
  }).join('');
}
$('#essay-list').onclick = (ev) => {
  const li = ev.target.closest('li[data-essay]');
  if (li) selectEssay(li.dataset.essay);
};

// ---------------- Process 2: [human select] active consideration ----------------
function selectConsideration(id) {
  ui.activeConsiderationId = ui.activeConsiderationId === id ? null : id;
  renderConsiderations(); renderCenter();
}

function renderConsiderations() {
  const el = $('#consideration-list');
  $('#btn-clear-cons').hidden = !ui.activeConsiderationId;
  if (!S.considerations.length) {
    el.innerHTML = `<p class="muted">Run the analysis to decompose the rubric into considerations.</p>`;
    return;
  }
  const spans = spansFor(ui.currentEssayId);
  el.innerHTML = S.rubric.criteria.map((c) => {
    const cons = S.considerations.filter((k) => k.criterionId === c.id);
    return `<div class="crit"><div class="crit-name"><span class="swatch" style="background:${criterionColor(S.rubric, c.id)}"></span>${esc(c.name)}</div>
      ${cons.map((k) => {
        const n = spans.filter((s) => s.considerationId === k.id).length;
        return `<div class="cons ${k.id === ui.activeConsiderationId ? 'active' : ''}" data-consideration="${esc(k.id)}">
          <span class="cid">${esc(k.id)}</span><span>${esc(k.text)}</span><span class="count">${n}</span></div>`;
      }).join('')}</div>`;
  }).join('');
}
$('#consideration-list').onclick = (ev) => {
  const d = ev.target.closest('[data-consideration]');
  if (d) selectConsideration(d.dataset.consideration);
};
$('#btn-clear-cons').onclick = () => selectConsideration(ui.activeConsiderationId);

// ---------------- Process 2: [tool_1 translate] highlighted_essay + evidence_map ----------------
function renderCenter() {
  const essay = currentEssay();
  if (!essay) {
    $('#essay-header').innerHTML = '';
    $('#evidence-map').innerHTML = '';
    $('#essay').innerHTML = '<div class="empty">No essays loaded. Open Setup.</div>';
    return;
  }
  const spans = spansFor(essay.id);
  const active = S.considerations.find((c) => c.id === ui.activeConsiderationId);
  $('#essay-header').innerHTML = `<h1>${esc(essay.title)}</h1><span class="muted">${esc(essay.author || '')} · ${essay.text.split(/\s+/).filter(Boolean).length} words</span>`;
  if (S.considerations.length && S.evidenceSpans[essay.id]) {
    $('#evidence-map').hidden = false;
    $('#evidence-map').innerHTML =
      `<h2>Evidence map ${active ? `<span class="muted" style="text-transform:none;letter-spacing:0">${esc(active.id)}: ${esc(active.text)}</span>` : ''}</h2>` +
      renderEvidenceMap({ text: essay.text, spans, considerations: S.considerations, rubric: S.rubric, activeConsiderationId: ui.activeConsiderationId }) +
      `<div class="legend">${Object.entries(STANCE_COLORS).map(([k, c]) => `<span style="--c:${c}">${k}</span>`).join('')}</div>`;
  } else {
    $('#evidence-map').hidden = false;
    $('#evidence-map').innerHTML = `<p class="muted" style="margin:0">${S.job.status === 'running' ? spinner('Evidence is being extracted…') : 'No evidence extracted for this essay yet.'}</p>`;
  }
  $('#essay').innerHTML = renderHighlightedEssay({
    text: essay.text, spans, considerations: S.considerations, rubric: S.rubric,
    activeConsiderationId: ui.activeConsiderationId, snippets: ui.fb.essaySnippets,
  });
}

$('#evidence-map').onclick = (ev) => {
  const mark = ev.target.closest('.evmark');
  if (mark) return flashSpan(Number(mark.dataset.span));
  const row = ev.target.closest('[data-consideration]');
  if (row) selectConsideration(row.dataset.consideration);
};
$('#essay').onclick = (ev) => {
  if (!window.getSelection().isCollapsed) return;
  const m = ev.target.closest('mark[data-span]');
  if (!m) return;
  const s = spansFor(ui.currentEssayId)[Number(m.dataset.span)];
  if (s && s.considerationId !== ui.activeConsiderationId) selectConsideration(s.considerationId);
};
function flashSpan(i) {
  const s = spansFor(ui.currentEssayId)[i];
  if (s && s.considerationId !== ui.activeConsiderationId) selectConsideration(s.considerationId);
  const el = document.querySelector(`#essay mark[data-span="${i}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1300);
}

// ---------------- tabs ----------------
document.querySelector('.tabs').onclick = (ev) => {
  const b = ev.target.closest('button[data-tab]');
  if (!b) return;
  ui.tab = b.dataset.tab;
  renderTabs();
};
function renderTabs() {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  for (const t of ['score', 'feedback', 'compare']) $(`#tab-${t}`).hidden = t !== ui.tab;
  if (ui.tab === 'score') renderScore();
  if (ui.tab === 'feedback') renderFeedback();
  if (ui.tab === 'compare') renderCompare();
}

// ---------------- Process 5: [human evaluate] scores ----------------
function renderScore() {
  const el = $('#tab-score');
  const essay = currentEssay();
  if (!essay || !S.rubric) { el.innerHTML = '<p class="muted">Select an essay.</p>'; return; }
  const sc = S.scores[essay.id] || {};
  const t = totalScore(essay.id);
  el.innerHTML = `<div class="total">Total: ${t === null ? '—' : t} / ${maxTotal()}</div>` +
    S.rubric.criteria.map((c) => {
      const v = sc[c.id];
      const level = c.levels.find((l) => l.score === v);
      const opts = Array.from({ length: c.maxScore + 1 }, (_, i) => i);
      return `<div class="score-row" data-criterion="${esc(c.id)}">
        <div class="head"><b><span class="swatch" style="background:${criterionColor(S.rubric, c.id)}"></span> ${esc(c.name)}</b><span class="muted">${v ?? '–'} / ${c.maxScore}</span></div>
        <div class="level-desc">${esc(c.description)}</div>
        <div class="levels">${opts.map((i) => {
          const l = c.levels.find((x) => x.score === i);
          return `<button data-score="${i}" class="${v === i ? 'on' : ''}" title="${esc(l?.descriptor || '')}">${i}</button>`;
        }).join('')}${v !== undefined ? '<button data-score="" class="link">clear</button>' : ''}</div>
        ${level ? `<div class="level-desc">▸ ${esc(level.descriptor)}</div>` : ''}
      </div>`;
    }).join('');
}
$('#tab-score').onclick = async (ev) => {
  const b = ev.target.closest('button[data-score]');
  if (!b) return;
  const cid = b.closest('[data-criterion]').dataset.criterion;
  const essayId = ui.currentEssayId;
  const next = { ...(S.scores[essayId] || {}) };
  if (b.dataset.score === '') delete next[cid]; else next[cid] = Number(b.dataset.score);
  try {
    const r = await api('PUT', `/api/scores/${encodeURIComponent(essayId)}`, next);
    S.scores[essayId] = r.scores;
    renderScore(); renderEssayList();
  } catch (e) { toast(e.message, true); }
};

// ---------------- Process 6: feedback ----------------
function renderFeedback() {
  const el = $('#tab-feedback');
  const essay = currentEssay();
  if (!essay) { el.innerHTML = '<p class="muted">Select an essay.</p>'; return; }
  const fb = ui.fb;
  const reqs = S.feedbackRequests;
  const recorded = S.feedback[essay.id] || [];
  const canGenerate = fb.essaySnippets.length && fb.feedbackRequest && !fb.busy;

  let html = `
    <h3>1 · Essay snippets</h3>
    <p class="muted" style="margin:0 0 4px;font-size:12px">Select text in the essay, then click “Add essay snippet”.</p>
    <div class="chips">${fb.essaySnippets.map((s, i) => `<div class="chip">“${esc(s.text)}”<button data-rm-essay="${i}" title="Remove">×</button></div>`).join('') || '<span class="muted">none</span>'}</div>
    <h3>2 · Rubric snippets</h3>
    <div class="rubric-text" id="rubric-text">${S.rubric.criteria.map((c) =>
      `<p><b>${esc(c.name)}:</b> ${esc(c.description)}</p>` +
      c.levels.map((l) => `<p class="muted">${l.score} — ${esc(l.descriptor)}</p>`).join('')).join('')}</div>
    <p class="muted" style="margin:2px 0 4px;font-size:12px">Select rubric text to add it.</p>
    <div class="chips">${fb.rubricSnippets.map((s, i) => `<div class="chip rub">“${esc(s)}”<button data-rm-rubric="${i}" title="Remove">×</button></div>`).join('')}</div>
    <h3>3 · Feedback type</h3>
    <div class="req">${Object.entries(reqs).map(([k, label]) => `<button data-req="${k}" class="${fb.feedbackRequest === k ? 'on' : ''}">${esc(label)}</button>`).join('')}</div>
    <div class="row end">
      ${fb.essaySnippets.length || fb.rubricSnippets.length ? '<button data-act="clear">Clear</button>' : ''}
      <button class="primary" data-act="generate" ${canGenerate ? '' : 'disabled'}>${fb.feedbackDrafts ? 'Regenerate drafts' : 'Generate feedback drafts'}</button>
    </div>`;

  if (fb.busy) html += `<p>${spinner(fb.busy)}</p>`;
  if (fb.error) html += `<p class="error">${esc(fb.error)}</p>`;

  if (fb.retrievedPassages) {
    html += `<h3>Retrieved course materials <span class="muted">(${fb.retrievedPassages.length})</span></h3>` +
      (fb.retrievedPassages.map((p) => `<div class="passage"><b>${esc(p.title)}</b>${esc(p.text)}</div>`).join('') || '<p class="muted">No matching passages.</p>');
  }
  if (fb.feedbackDrafts) {
    html += `<h3>4 · Pick a draft</h3>` + fb.feedbackDrafts.map((d, i) =>
      `<div class="draft ${fb.feedback1 === d ? 'on' : ''}" data-draft="${i}">${esc(d)}</div>`).join('');
  }
  if (fb.feedback1 !== null) {
    const sim = aiSimilarity(fb.feedback1, fb.feedback2);
    html += `<h3>5 · Edit</h3>
      <textarea id="fb-editor" rows="6">${esc(fb.feedback2)}</textarea>
      <div id="ai-sim">${aiSimHtml(sim)}</div>
      <div class="row end">
        <button data-act="reset-edit">Revert to draft</button>
        <button class="danger" data-act="discard">Discard</button>
        <button class="primary" data-act="approve">Approve &amp; record</button>
      </div>`;
  }
  html += `<h3>Recorded feedback <span class="muted">(${recorded.length})</span></h3>` +
    (recorded.slice().reverse().map((f) => `<div class="recorded">${esc(f.text)}
      <div class="meta"><span>${esc(reqs[f.feedbackRequest] || '')} · AI-written ${Math.round(f.aiSimilarity * 100)}% · ${new Date(f.recordedAt).toLocaleString()}</span>
      <button class="link" data-del-feedback="${esc(f.id)}">delete</button></div></div>`).join('') || '<p class="muted">None yet.</p>');
  el.innerHTML = html;
}

function aiSimHtml(sim) {
  const pct = Math.round(sim * 100);
  const color = sim > 0.85 ? 'var(--bad)' : sim > 0.5 ? 'var(--warn)' : 'var(--ok)';
  const note = sim > 0.85 ? 'mostly AI wording — consider personalizing' : sim > 0.5 ? 'partly edited' : 'largely your own words';
  return `<div class="muted" style="font-size:12px">AI similarity: <b style="color:${color}">${pct}%</b> · ${note}</div>
    <div class="meter"><div style="width:${pct}%;background:${color}"></div></div>`;
}

$('#tab-feedback').addEventListener('input', (ev) => {
  if (ev.target.id !== 'fb-editor') return;
  ui.fb.feedback2 = ev.target.value;                           // [human modify] feedback_1 -> feedback_2
  $('#ai-sim').innerHTML = aiSimHtml(aiSimilarity(ui.fb.feedback1, ui.fb.feedback2)); // [tool_1 evaluate]
});

$('#tab-feedback').onclick = async (ev) => {
  const fb = ui.fb;
  const t = ev.target;
  if (t.dataset.rmEssay !== undefined) { fb.essaySnippets.splice(Number(t.dataset.rmEssay), 1); renderFeedback(); renderCenter(); return; }
  if (t.dataset.rmRubric !== undefined) { fb.rubricSnippets.splice(Number(t.dataset.rmRubric), 1); renderFeedback(); return; }
  if (t.dataset.req) { fb.feedbackRequest = t.dataset.req; renderFeedback(); return; } // [human specify]
  if (t.dataset.delFeedback) {
    if (!confirm('Delete this recorded feedback?')) return;
    await api('DELETE', `/api/feedback/${encodeURIComponent(ui.currentEssayId)}/${encodeURIComponent(t.dataset.delFeedback)}`);
    S.feedback[ui.currentEssayId] = S.feedback[ui.currentEssayId].filter((f) => f.id !== t.dataset.delFeedback);
    renderFeedback(); renderEssayList(); return;
  }
  const draft = t.closest('[data-draft]');
  if (draft) { // [human select] feedback_drafts_1* -> feedback_1
    if (fb.feedback1 !== null && fb.feedback2 !== fb.feedback1 && !confirm('Replace your edits with this draft?')) return;
    fb.feedback1 = fb.feedbackDrafts[Number(draft.dataset.draft)];
    fb.feedback2 = fb.feedback1;
    renderFeedback();
    return;
  }
  const act = t.dataset.act;
  if (act === 'clear') { ui.fb = freshFeedback(); renderFeedback(); renderCenter(); }
  if (act === 'generate') generateFeedback();
  if (act === 'reset-edit') { fb.feedback2 = fb.feedback1; renderFeedback(); }
  if (act === 'discard') { fb.feedback1 = null; fb.feedback2 = ''; renderFeedback(); } // approval = discard
  if (act === 'approve') approveFeedback();
};

async function generateFeedback() {
  const fb = ui.fb;
  const essayId = ui.currentEssayId;
  const req = { essaySnippets: fb.essaySnippets.map((s) => s.text), rubricSnippets: fb.rubricSnippets, feedbackRequest: fb.feedbackRequest };
  fb.error = ''; fb.feedbackDrafts = null; fb.feedback1 = null; fb.feedback2 = '';
  try {
    fb.busy = 'Retrieving course materials (tool_3)…'; renderFeedback();
    const r = await api('POST', '/api/retrieve', req);                       // [tool_3 match]
    if (ui.fb !== fb || ui.currentEssayId !== essayId) return;
    fb.retrievedPassages = r.retrievedPassages;
    fb.busy = 'Generating feedback drafts (model_1)…'; renderFeedback();
    const d = await api('POST', '/api/feedback/drafts', { ...req, retrievedPassages: fb.retrievedPassages }); // [model_1 generate]~
    if (ui.fb !== fb) return;
    fb.feedbackDrafts = d.feedbackDrafts;
  } catch (e) { fb.error = e.message; }
  fb.busy = '';
  if (ui.fb === fb && ui.tab === 'feedback') renderFeedback();
}

async function approveFeedback() { // [human evaluate] approval_1 = approve -> [tool_1 execute]
  const fb = ui.fb;
  if (!fb.feedback2.trim()) return toast('Feedback is empty', true);
  try {
    const entry = await recordFeedback({
      essayId: ui.currentEssayId, text: fb.feedback2, original: fb.feedback1,
      aiSimilarity: aiSimilarity(fb.feedback1, fb.feedback2),
      feedbackRequest: fb.feedbackRequest, essaySnippets: fb.essaySnippets.map((s) => s.text),
    });
    (S.feedback[ui.currentEssayId] ||= []).push(entry);
    fb.feedback1 = null; fb.feedback2 = ''; fb.feedbackDrafts = null; fb.retrievedPassages = null;
    toast('Feedback recorded');
    renderFeedback(); renderEssayList();
  } catch (e) { toast(e.message, true); }
}

// ---- text selection -> essay_snippets_1* / rubric_snippets_1* ([human select]) ----
const floatBtn = $('#float-add');
let pendingSelection = null;
document.addEventListener('mouseup', () => setTimeout(checkSelection, 0));
function checkSelection() {
  const sel = window.getSelection();
  const text = sel.toString().trim();
  if (sel.isCollapsed || !text || !sel.rangeCount) { floatBtn.hidden = true; pendingSelection = null; return; }
  const range = sel.getRangeAt(0);
  const essayEl = $('#essay'), rubricEl = $('#rubric-text');
  let kind = null;
  if (essayEl.contains(range.commonAncestorContainer)) kind = 'essay';
  else if (rubricEl && rubricEl.contains(range.commonAncestorContainer)) kind = 'rubric';
  if (!kind) { floatBtn.hidden = true; return; }
  if (kind === 'essay') {
    const pre = document.createRange();
    pre.setStart(essayEl, 0);
    pre.setEnd(range.startContainer, range.startOffset);
    const raw = sel.toString();
    const start = pre.toString().length + (raw.length - raw.trimStart().length);
    pendingSelection = { kind, text, start, end: start + text.length };
  } else pendingSelection = { kind, text };
  const rect = range.getBoundingClientRect();
  floatBtn.textContent = kind === 'essay' ? '+ Add essay snippet' : '+ Add rubric snippet';
  floatBtn.style.left = `${Math.max(8, rect.left)}px`;
  floatBtn.style.top = `${Math.max(8, rect.top - 34)}px`;
  floatBtn.hidden = false;
}
floatBtn.addEventListener('mousedown', (e) => e.preventDefault());
floatBtn.onclick = () => {
  const p = pendingSelection;
  if (!p) return;
  if (p.kind === 'essay') {
    const essay = currentEssay();
    if (essay.text.slice(p.start, p.end) !== p.text) { p.start = essay.text.indexOf(p.text); p.end = p.start + p.text.length; }
    ui.fb.essaySnippets.push({ text: p.text, start: p.start, end: p.end });
  } else if (!ui.fb.rubricSnippets.includes(p.text)) ui.fb.rubricSnippets.push(p.text);
  window.getSelection().removeAllRanges();
  floatBtn.hidden = true; pendingSelection = null;
  if (ui.tab !== 'feedback') ui.tab = 'feedback';
  renderTabs(); renderCenter();
};

// ---------------- Processes 3 & 4: baseline, grading canvas, comparison ----------------
function renderCompare() {
  const el = $('#tab-compare');
  const essay = currentEssay();
  if (!essay) { el.innerHTML = '<p class="muted">Select an essay.</p>'; return; }
  const base = essayById(S.baselineId);
  const key = `${essay.id}|${S.baselineId}`;
  const comparison = S.comparisons[key];
  el.innerHTML = `
    <h3>Baseline essay</h3>
    <div class="row" style="margin-top:0">
      <select id="baseline-select" ${ui.baselineBusy ? 'disabled' : ''}>
        <option value="">— choose a baseline —</option>
        ${S.essays.map((e) => `<option value="${esc(e.id)}" ${e.id === S.baselineId ? 'selected' : ''}>${esc(e.title)}${totalScore(e.id) !== null ? ` (${totalScore(e.id)}/${maxTotal()})` : ''}</option>`).join('')}
      </select>
      <button data-act="use-current" ${ui.baselineBusy || essay.id === S.baselineId ? 'disabled' : ''}>Use current</button>
    </div>
    <h3>Grading canvas <span class="muted">— similarity to baseline</span></h3>
    ${ui.baselineBusy ? `<p>${spinner('Encoding essays (model_2) and matching (tool_2)…')}</p>` :
      renderGradingCanvas({ essays: S.essays, similarityScores: ui.similarityScores, baselineId: S.baselineId, currentId: essay.id })}
    <h3>Comparison: ${esc(essay.title)} vs ${base ? esc(base.title) : 'baseline'}</h3>
    ${!base ? '<p class="muted">Choose a baseline first.</p>' :
      base.id === essay.id ? '<p class="muted">The current essay is the baseline. Select another essay to compare.</p>' : `
      <div class="row" style="margin-top:0"><button class="primary" data-act="compare" ${ui.comparisonBusy ? 'disabled' : ''}>${comparison ? 'Regenerate comparison' : 'Generate comparison'}</button></div>
      ${ui.comparisonBusy ? `<p>${spinner('Comparing (model_1)…')}</p>` : ''}
      ${comparison ? `<div class="card comparison">${esc(comparison)}</div>` : ''}`}`;
}

async function setBaseline(id) { // [human select] baseline -> [model_2 translate] -> [tool_2 match]
  if (!id) return;
  ui.baselineBusy = true; renderCompare();
  try {
    const r = await api('POST', '/api/baseline', { essayId: id });
    S.baselineId = r.baselineId;
    ui.similarityScores = r.similarityScores;
  } catch (e) { toast(e.message, true); }
  ui.baselineBusy = false;
  renderCompare(); renderEssayList();
}

$('#tab-compare').addEventListener('change', (ev) => {
  if (ev.target.id === 'baseline-select') setBaseline(ev.target.value);
});
$('#tab-compare').onclick = async (ev) => {
  const dot = ev.target.closest('.dot[data-essay]');
  if (dot) { selectEssay(dot.dataset.essay); return; }
  const act = ev.target.dataset.act;
  if (act === 'use-current') setBaseline(ui.currentEssayId);
  if (act === 'compare') { // [model_1 generate]~ comparison_1
    const currentId = ui.currentEssayId, baselineId = S.baselineId;
    ui.comparisonBusy = true; renderCompare();
    try {
      const r = await api('POST', '/api/comparison', { currentId, baselineId });
      S.comparisons[`${currentId}|${baselineId}`] = r.comparison;
    } catch (e) { toast(e.message, true); }
    ui.comparisonBusy = false;
    if (ui.tab === 'compare') renderCompare();
  }
};

// ---------------- Setup dialog: rubric_1, essays_1*, learning_materials_1* ----------------
const dlg = $('#setup');
$('#btn-setup').onclick = () => { buildSetup(); dlg.showModal(); };

function critRow(c = { id: '', name: '', description: '', maxScore: 4, levels: [] }) {
  return `<div class="crit-edit" data-crit>
    <input name="id" placeholder="ID" value="${esc(c.id)}"/>
    <input name="name" placeholder="Criterion name" value="${esc(c.name)}"/>
    <input name="maxScore" type="number" min="1" placeholder="Max" value="${esc(c.maxScore)}"/>
    <button type="button" data-rm title="Remove">×</button>
    <span></span><textarea name="description" rows="2" placeholder="Description">${esc(c.description)}</textarea><span></span><span></span>
    <textarea name="levels" rows="3" placeholder="Levels, one per line: 4: descriptor">${esc((c.levels || []).map((l) => `${l.score}: ${l.descriptor}`).join('\n'))}</textarea>
  </div>`;
}
function textRow(item = { title: '', text: '' }, kind) {
  return `<div class="text-edit" data-${kind} data-id="${esc(item.id || '')}">
    <input name="title" placeholder="Title" value="${esc(item.title)}"/>
    <button type="button" data-rm title="Remove">×</button>
    ${kind === 'essay' ? `<input name="author" placeholder="Author (optional)" value="${esc(item.author || '')}"/><span></span>` : ''}
    <textarea name="text" rows="4" placeholder="Text">${esc(item.text)}</textarea>
  </div>`;
}
function buildSetup() {
  const r = S.rubric || { title: '', task: '', criteria: [] };
  $('#setup-form').innerHTML = `
    <fieldset><legend>Rubric</legend>
      <input name="rtitle" placeholder="Rubric title" value="${esc(r.title)}" style="margin-bottom:6px"/>
      <textarea name="rtask" rows="2" placeholder="Assignment / task" style="margin-bottom:8px">${esc(r.task)}</textarea>
      <div id="crit-rows">${r.criteria.map(critRow).join('')}</div>
      <button type="button" data-add="crit">+ Criterion</button>
    </fieldset>
    <fieldset><legend>Essays</legend>
      <div id="essay-rows">${S.essays.map((e) => textRow(e, 'essay')).join('')}</div>
      <button type="button" data-add="essay">+ Essay</button>
      <label class="muted" style="margin-left:8px">or upload .txt files <input type="file" id="essay-files" multiple accept=".txt,.md,text/plain" style="width:auto"/></label>
    </fieldset>
    <fieldset><legend>Learning materials</legend>
      <div id="material-rows">${S.materials.map((m) => textRow(m, 'material')).join('')}</div>
      <button type="button" data-add="material">+ Material</button>
      <label class="muted" style="margin-left:8px">or upload .txt files <input type="file" id="material-files" multiple accept=".txt,.md,text/plain" style="width:auto"/></label>
    </fieldset>
    <div class="dialog-actions">
      <button type="button" data-act="sample">Load sample data</button>
      <span style="flex:1"></span>
      <button value="cancel" formnovalidate>Cancel</button>
      <button type="button" class="primary" data-act="save">Save</button>
    </div>`;
}
$('#setup-form').addEventListener('click', async (ev) => {
  const t = ev.target;
  if (t.dataset.rm !== undefined) t.parentElement.remove();
  if (t.dataset.add === 'crit') $('#crit-rows').insertAdjacentHTML('beforeend', critRow());
  if (t.dataset.add === 'essay') $('#essay-rows').insertAdjacentHTML('beforeend', textRow(undefined, 'essay'));
  if (t.dataset.add === 'material') $('#material-rows').insertAdjacentHTML('beforeend', textRow(undefined, 'material'));
  if (t.dataset.act === 'sample') {
    if (!confirm('Replace everything (including scores and feedback) with the sample data?')) return;
    await api('POST', '/api/sample');
    dlg.close(); resetUi(); await refresh();
  }
  if (t.dataset.act === 'save') saveSetup();
});
$('#setup-form').addEventListener('change', async (ev) => {
  const id = ev.target.id;
  if (id !== 'essay-files' && id !== 'material-files') return;
  const kind = id === 'essay-files' ? 'essay' : 'material';
  for (const f of ev.target.files) {
    const text = await f.text();
    $(`#${kind}-rows`).insertAdjacentHTML('beforeend', textRow({ title: f.name.replace(/\.[^.]+$/, ''), text }, kind));
  }
  ev.target.value = '';
});
async function saveSetup() {
  const f = $('#setup-form');
  const val = (el, n) => el.querySelector(`[name="${n}"]`)?.value ?? '';
  const rubric = {
    title: f.rtitle.value, task: f.rtask.value,
    criteria: [...f.querySelectorAll('[data-crit]')].map((row, i) => ({
      id: val(row, 'id') || `C${i + 1}`, name: val(row, 'name'), description: val(row, 'description'),
      maxScore: Number(val(row, 'maxScore')),
      levels: val(row, 'levels').split('\n').map((l) => l.match(/^\s*(\d+)\s*[:\-–]\s*(.+)$/)).filter(Boolean)
        .map((m) => ({ score: Number(m[1]), descriptor: m[2].trim() })),
    })),
  };
  const collect = (kind, prefix) => [...f.querySelectorAll(`[data-${kind}]`)].map((row, i) => ({
    id: row.dataset.id || `${prefix}${Date.now().toString(36)}${i}`,
    title: val(row, 'title') || `${kind[0].toUpperCase() + kind.slice(1)} ${i + 1}`,
    author: val(row, 'author') || undefined, text: val(row, 'text'),
  })).filter((x) => x.text.trim());
  try {
    await api('PUT', '/api/setup', { rubric, essays: collect('essay', 'e'), materials: collect('material', 'm') });
    dlg.close(); resetUi(); await refresh();
    toast('Saved. Run “Analyze essays” to update considerations and evidence.');
  } catch (e) { toast(e.message, true); }
}
function resetUi() {
  ui.currentEssayId = null; ui.activeConsiderationId = null; ui.fb = freshFeedback(); ui.similarityScores = [];
}

refresh().catch((e) => toast(e.message, true));
