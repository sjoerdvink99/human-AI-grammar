// Review Workspace — UI for all six processes of design.json.
// Identifiers in comments (r1…r25) refer to the design's representations.
import { esc, renderEvidenceView, renderEvidenceMap, renderSimilarityChart, editScore, exportReview } from './tool1.js';

const RECOMMENDATIONS = ['accept', 'minor revision', 'major revision', 'reject']; // r19 domain
const $ = (sel) => document.querySelector(sel);

const S = {
  data: null,              // server state: rubric r1, documents r2*, aspects r3*, evidence r4*, scores r15*, reviewBank r16*, finalReviews r25*
  ui: { docId: null, aspectId: null, tab: 'passage', editingRubric: false, addingDoc: false, addingBank: false },
  passage: {},             // per doc: { text: r9, sim: {status, result}, expl: {status, text} }
  review: {},              // per doc: P6 state
};

// ---------- helpers ----------
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || res.statusText);
  return out;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500);
}
const doc = () => S.data.documents.find((d) => d.id === S.ui.docId);                 // r5
const aspect = () => S.data.aspects.find((a) => a.id === S.ui.aspectId);             // r6
const docEvidence = () => S.data.evidence.filter((e) => e.docId === S.ui.docId);     // r4* for r5
const P = () => (S.passage[S.ui.docId] ??= { text: '', sim: { status: 'idle' }, expl: { status: 'idle' } });
const R = () => (S.review[S.ui.docId] ??= {
  strengths: [], weaknesses: [], recommendation: null, exemplars: null,
  drafts: { status: 'idle', items: [] }, r22_1: null, r22_2: null, verdict: null, final: null,
});

async function refresh() {
  S.data = await api('GET', '/api/state');
  if (!S.data.documents.find((d) => d.id === S.ui.docId)) S.ui.docId = S.data.documents[0]?.id ?? null;
  if (!S.data.aspects.find((a) => a.id === S.ui.aspectId)) S.ui.aspectId = null;
  render();
}

// ---------- render ----------
function render() {
  renderRubric(); renderDocs(); renderAnalyze(); renderAspects(); renderCenter(); renderTabs();
}

// r1 rubric: shown read-only, editable through a form
function renderRubric() {
  const r = S.data.rubric, el = $('#rubric-panel');
  if (!S.ui.editingRubric) {
    el.innerHTML = `<h2>Rubric <button class="link" data-act="edit-rubric">Edit</button></h2>
      <div class="card small"><b>${esc(r.title)}</b>
      ${r.criteria.map((c) => `<div style="margin-top:4px"><b>${esc(c.name)}</b> <span class="muted">(${c.scale.min}–${c.scale.max})</span><br><span class="muted">${esc(c.description)}</span></div>`).join('')}</div>`;
    return;
  }
  el.innerHTML = `<h2>Rubric</h2><form class="card stack small" id="rubric-form">
    <input name="title" value="${esc(r.title)}" placeholder="Rubric title">
    ${r.criteria.map((c, i) => criterionFields(c, i)).join('')}
    <div class="row"><button type="button" data-act="add-criterion">+ Criterion</button><span class="spacer" style="flex:1"></span>
    <button type="button" data-act="cancel-rubric">Cancel</button><button class="primary">Save</button></div>
    <div class="muted">Changing criteria requires re-running the analysis.</div></form>`;
}
function criterionFields(c, i) {
  return `<fieldset class="crit-fields stack" data-i="${i}" style="border:1px solid var(--rule);border-radius:6px;padding:6px">
    <input name="id" type="hidden" value="${esc(c.id)}">
    <div class="row"><input name="name" value="${esc(c.name)}" placeholder="Name"><button type="button" data-act="del-criterion" title="Remove">×</button></div>
    <textarea name="description" rows="2" placeholder="What does this criterion assess?">${esc(c.description)}</textarea>
    <div class="row">Scale <input name="min" type="number" value="${c.scale.min}" style="width:60px"> to <input name="max" type="number" value="${c.scale.max}" style="width:60px"></div></fieldset>`;
}
function readRubricForm() {
  const f = $('#rubric-form');
  return {
    title: f.title.value,
    criteria: [...f.querySelectorAll('.crit-fields')].map((fs, i) => ({
      id: fs.querySelector('[name=id]').value || `c${Date.now().toString(36)}${i}`,
      name: fs.querySelector('[name=name]').value.trim(),
      description: fs.querySelector('[name=description]').value.trim(),
      scale: { min: Number(fs.querySelector('[name=min]').value), max: Number(fs.querySelector('[name=max]').value) },
    })),
  };
}

// r2 documents* — P2 [human select] picks r5
function renderDocs() {
  const el = $('#docs-panel');
  el.innerHTML = `<h2>Documents (${S.data.documents.length}) <button class="link" data-act="toggle-add-doc">${S.ui.addingDoc ? 'Close' : '+ Add'}</button></h2>
    ${S.ui.addingDoc ? `<form id="doc-form" class="card stack small">
      <input name="title" placeholder="Title" required>
      <textarea name="text" rows="6" placeholder="Paste the document text, or load a .txt/.md file below" required></textarea>
      <input type="file" name="file" accept=".txt,.md,text/plain">
      <button class="primary">Add document</button></form>` : ''}
    <ul class="list">${S.data.documents.map((d) => {
      const n = S.data.evidence.filter((e) => e.docId === d.id).length;
      const scored = S.data.scores[d.id] && Object.keys(S.data.scores[d.id]).length;
      const reviewed = S.data.finalReviews.some((f) => f.docId === d.id);
      return `<li data-doc="${d.id}" class="${d.id === S.ui.docId ? 'on' : ''}"><span class="grow">${esc(d.title)}
        <br><span class="muted small">${n} evidence${scored ? ' · scored' : ''}${reviewed ? ' · reviewed' : ''}</span></span>
        <button class="link" data-del-doc="${d.id}" title="Remove document">×</button></li>`;
    }).join('')}</ul>`;
}

// P1 trigger
function renderAnalyze() {
  const j = S.data.analysis || { status: 'idle' }, el = $('#analyze-panel');
  const running = j.status === 'running';
  el.innerHTML = `<button class="primary" data-act="analyze" ${running ? 'disabled' : ''} style="width:100%">
      ${S.data.aspects.length ? 'Re-analyze pool' : 'Analyze pool'}</button>
    ${running ? `<div class="loading small" style="margin-top:6px">${j.phase === 'decompose' ? 'Decomposing rubric into review questions…' : `Extracting evidence ${j.done}/${j.total} documents…`}</div>` : ''}
    ${j.error ? `<div class="error">${esc(j.error)}</div>` : ''}
    <div class="muted small" style="margin-top:4px">The model turns the rubric into review questions and finds verbatim evidence in every document.</div>`;
}

// r3 aspects* — P2 [human select] picks r6
function renderAspects() {
  const el = $('#aspects-panel');
  if (!S.data.aspects.length) { el.innerHTML = '<h2>Review questions</h2><div class="muted small">Run the analysis to generate review questions.</div>'; return; }
  const ev = docEvidence();
  el.innerHTML = `<h2>Review questions</h2>` + S.data.rubric.criteria.map((c) => {
    const as = S.data.aspects.filter((a) => a.criterionId === c.id);
    if (!as.length) return '';
    return `<div class="crit">${esc(c.name)}</div><ul class="list">${as.map((a) => {
      const n = ev.filter((e) => e.aspectId === a.id).length;
      return `<li data-aspect="${a.id}" class="${a.id === S.ui.aspectId ? 'on' : ''}"><span class="muted small">${a.id}</span><span class="grow small">${esc(a.question)}</span><span class="count">${n}</span></li>`;
    }).join('')}</ul>`;
  }).join('');
}

// Centre: r7 evidence view + r8 evidence map (P2 [tool_1 translate])
function renderCenter() {
  const d = doc();
  if (!d) { $('#doc-head').innerHTML = '<div class="muted">Add a document to begin.</div>'; $('#evidence-map').innerHTML = ''; $('#evidence-view').innerHTML = ''; return; }
  const a = aspect(), ev = docEvidence(), r = R();
  $('#doc-head').innerHTML = `<h2>${esc(d.title)}</h2>
    <div class="muted small">${a ? `Highlighting evidence for <b>${a.id}</b>: ${esc(a.question)} (${ev.filter((e) => e.aspectId === a.id).length} spans)` : 'Select a review question to highlight its evidence.'}
    Select text in the document to compare, explain, or mark it.</div>`;
  $('#evidence-map').innerHTML = S.data.aspects.length ? renderEvidenceMap(d, S.data.aspects, ev, S.ui.aspectId) : '';
  $('#evidence-view').innerHTML = renderEvidenceView(d, ev, S.ui.aspectId, r);
}

function renderTabs() {
  const tabs = [['passage', 'Passage'], ['scores', 'Scores'], ['review', 'Review'], ['bank', 'Review bank']];
  $('#tabs').innerHTML = tabs.map(([k, l]) => `<button data-tab="${k}" class="${S.ui.tab === k ? 'on' : ''}">${l}</button>`).join('');
  const body = $('#tab-body');
  if (!doc() && S.ui.tab !== 'bank') { body.innerHTML = '<div class="muted">No document selected.</div>'; return; }
  body.innerHTML = { passage: passageTab, scores: scoresTab, review: reviewTab, bank: bankTab }[S.ui.tab]();
}

// P3 + P4: r9 passage, r12/r13 similarity, r14 explanation
function passageTab() {
  const p = P();
  if (!p.text) return '<div class="muted">Select a passage in the document, then choose <b>Compare with pool</b> or <b>Explain</b> from the toolbar.</div>';
  let html = `<h3>Selected passage</h3><blockquote>${esc(p.text)}</blockquote>
    <div class="row" style="margin-top:8px"><button data-act="compare" ${p.sim.status === 'loading' ? 'disabled' : ''}>Compare with pool</button>
    <button data-act="explain" ${p.expl.status === 'loading' ? 'disabled' : ''}>${p.expl.status === 'done' ? 'Regenerate explanation' : 'Explain'}</button></div>`;
  html += '<h3>Similarity to documents in the pool</h3>';
  if (p.sim.status === 'loading') html += '<div class="loading">Encoding passage and documents…</div>';
  else if (p.sim.status === 'error') html += `<div class="error">${esc(p.sim.error)}</div>`;
  else if (p.sim.status === 'done') {
    const { similarities, passageVector, facets } = p.sim.result;
    const top = passageVector.map((v, i) => [v, facets[i]]).sort((a, b) => b[0] - a[0]).slice(0, 5).filter(([v]) => v > 0.2);
    html += renderSimilarityChart(similarities, S.ui.docId);
    html += `<div class="muted small">Passage is mostly about:</div><div class="facets">${top.map(([v, f]) => `<span>${esc(f)} ${v.toFixed(2)}</span>`).join('') || '<span>no strong facet</span>'}</div>`;
  } else html += '<div class="muted small">Not computed yet.</div>';
  html += '<h3>Explanation</h3>';
  if (p.expl.status === 'loading') html += '<div class="loading">Generating explanation…</div>';
  else if (p.expl.status === 'error') html += `<div class="error">${esc(p.expl.error)}</div>`;
  else if (p.expl.status === 'done') html += `<div class="card" style="white-space:pre-wrap">${esc(p.expl.text)}</div>`;
  else html += '<div class="muted small">Not generated yet.</div>';
  return html;
}

// P5: [human evaluate] r5 + r1 -> r15 scores*
function scoresTab() {
  const saved = S.data.scores[S.ui.docId] || {};
  return `<h3>Score this document</h3><form id="scores-form">${S.data.rubric.criteria.map((c) => {
    const v = saved[c.id] ?? Math.round((c.scale.min + c.scale.max) / 2);
    return `<div class="slider-row"><label title="${esc(c.description)}"><b>${esc(c.name)}</b><br><span class="muted small">${esc(c.description)}</span></label>
      <input type="range" name="${c.id}" min="${c.scale.min}" max="${c.scale.max}" step="1" value="${v}" data-set="${saved[c.id] !== undefined}">
      <output>${saved[c.id] ?? '–'}</output></div>`;
  }).join('')}
  <div class="row" style="margin-top:12px"><button class="primary">Save scores</button>
  <span class="muted small">${Object.keys(saved).length ? 'Saved.' : 'Not scored yet.'}</span></div></form>`;
}

// P6: strengths/weaknesses -> recommendation -> exemplars -> drafts -> select -> modify -> edit score -> verdict -> submit
function reviewTab() {
  const r = R();
  const chip = (kind, s, i) => `<div class="chip ${kind[0]}"><span>“${esc(s)}”</span><button class="link" data-del-mark="${kind}:${i}">×</button></div>`;
  let html = `<h3>Strengths <span class="muted small">(${r.strengths.length})</span></h3>
    ${r.strengths.map((s, i) => chip('strengths', s, i)).join('') || '<div class="muted small">Select text in the document and choose “+ Strength”.</div>'}
    <h3>Weaknesses <span class="muted small">(${r.weaknesses.length})</span></h3>
    ${r.weaknesses.map((s, i) => chip('weaknesses', s, i)).join('') || '<div class="muted small">Select text in the document and choose “+ Weakness”.</div>'}
    <h3>Recommendation</h3><div class="row" style="flex-wrap:wrap">${RECOMMENDATIONS.map((x) => `<button data-rec="${x}" class="${r.recommendation === x ? 'on' : ''}">${x}</button>`).join('')}</div>
    <div style="margin-top:10px"><button class="primary" data-act="drafts" ${(!r.recommendation || !(r.strengths.length + r.weaknesses.length) || r.drafts.status === 'loading') ? 'disabled' : ''}>
      ${r.drafts.items.length ? 'Regenerate drafts' : 'Generate drafts'}</button></div>`;
  if (r.exemplars) html += `<details style="margin-top:8px"><summary>${r.exemplars.length} example reviews matched from the bank</summary>${r.exemplars.map((e) => `<div class="draft muted"><b>${esc(e.recommendation)}</b>\n${esc(e.text)}</div>`).join('')}</details>`;
  if (r.drafts.status === 'loading') html += '<div class="loading" style="margin-top:8px">Drafting candidate reviews…</div>';
  if (r.drafts.status === 'error') html += `<div class="error">${esc(r.drafts.error)}</div>`;
  if (r.drafts.items.length && !r.r22_1) {
    html += '<h3>Candidate drafts — pick one</h3>' + r.drafts.items.map((d, i) => `<div class="draft">${esc(d)}<div style="margin-top:6px"><button data-use-draft="${i}">Use this draft</button></div></div>`).join('');
  }
  if (r.r22_1 !== null) {
    const score = editScore(r.r22_1, r.r22_2);
    html += `<h3>Your review</h3>
      <textarea id="review-editor" rows="14">${esc(r.r22_2)}</textarea>
      <div class="row small" style="margin-top:6px"><span>Changed by you:</span><div class="meter" style="flex:1"><div id="edit-meter" style="width:${(score * 100).toFixed(0)}%"></div></div><b id="edit-score">${(score * 100).toFixed(0)}%</b></div>
      <details><summary>Original draft</summary><div class="draft muted">${esc(r.r22_1)}</div></details>
      ${r.final ? '' : `<div class="row" style="margin-top:10px"><button class="primary" data-verdict="approve">Approve &amp; submit</button><button data-verdict="reject">Reject draft</button></div>`}`;
  }
  if (r.final) html += `<h3>Submitted</h3><div class="card small">Review submitted ${new Date(r.final.submittedAt).toLocaleString()} and downloaded as Markdown.</div>`;
  const past = S.data.finalReviews.filter((f) => f.docId === S.ui.docId);
  if (past.length) html += `<details style="margin-top:10px"><summary>${past.length} submitted review(s) for this document</summary>${past.map((f) => `<div class="draft">${esc(f.text)}</div>`).join('')}</details>`;
  return html;
}

// r16 review bank*
function bankTab() {
  return `<h3>Example reviews used for drafting</h3>
    <form id="bank-form" class="card stack small"><select name="recommendation">${RECOMMENDATIONS.map((x) => `<option>${x}</option>`).join('')}</select>
    <textarea name="text" rows="4" placeholder="Paste an example review" required></textarea><button class="primary">Add to bank</button></form>
    ${S.data.reviewBank.map((b) => `<div class="draft" style="margin-top:8px"><div class="row"><b class="grow" style="flex:1">${esc(b.recommendation)}</b><button class="link" data-del-bank="${b.id}">×</button></div>${esc(b.text)}</div>`).join('')}`;
}

// ---------- actions ----------
// P1: [model_1 decompose]~ -> [model_1 extract]
async function analyze() {
  await api('POST', '/api/analyze');
  pollAnalysis();
}
function pollAnalysis() {
  const poll = async () => {
    await refresh();
    if (S.data.analysis?.status === 'running') setTimeout(poll, 1500);
    else if (S.data.analysis?.status === 'done') { if (!S.ui.aspectId) S.ui.aspectId = S.data.aspects[0]?.id ?? null; render(); toast('Analysis complete'); }
  };
  poll();
}

// P3: [model_2 translate] -> [tool_2 match] (server) -> [tool_1 translate] (render)
async function compare() {
  const p = P();
  p.sim = { status: 'loading' }; S.ui.tab = 'passage'; renderTabs();
  try { p.sim = { status: 'done', result: await api('POST', '/api/similarity', { passage: p.text }) }; }
  catch (e) { p.sim = { status: 'error', error: e.message }; }
  renderTabs();
}

// P4: [model_1 generate]~
async function explain() {
  const p = P();
  p.expl = { status: 'loading' }; S.ui.tab = 'passage'; renderTabs();
  try { p.expl = { status: 'done', text: (await api('POST', '/api/explain', { docId: S.ui.docId, passage: p.text })).explanation }; }
  catch (e) { p.expl = { status: 'error', error: e.message }; }
  renderTabs();
}

// P6: [tool_3 match] -> [model_1 generate]~
async function generateDrafts() {
  const r = R();
  const input = { strengths: r.strengths, weaknesses: r.weaknesses, recommendation: r.recommendation };
  r.drafts = { status: 'loading', items: [] }; r.r22_1 = r.r22_2 = null; r.verdict = null; r.final = null; renderTabs();
  try {
    r.exemplars = (await api('POST', '/api/exemplars', input)).exemplars;   // r20*
    renderTabs();
    const { drafts } = await api('POST', '/api/drafts', { ...input, exemplars: r.exemplars.map(({ recommendation, text }) => ({ recommendation, text })) });
    r.drafts = { status: 'done', items: drafts };                            // r21*
  } catch (e) { r.drafts = { status: 'error', error: e.message, items: [] }; }
  renderTabs();
}

// P6: [human evaluate] -> r24, then [tool_1 execute] -> r25
async function verdict(v) {
  const r = R();
  r.verdict = v;                                                             // r24
  if (v === 'reject') { r.r22_1 = r.r22_2 = null; renderTabs(); toast('Draft rejected — pick another or regenerate'); return; }
  try {
    r.final = await exportReview({ doc: doc(), text: r.r22_2, verdict: v }); // r25
    await refresh();
    toast('Review submitted');
  } catch (e) { toast(e.message); }
}

// ---------- events ----------
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button, li[data-doc], li[data-aspect], g.map-row');
  if (!t) return;
  try {
    const act = t.dataset.act;
    if (t.matches('li[data-doc]') && !ev.target.closest('[data-del-doc]')) { S.ui.docId = t.dataset.doc; hideToolbar(); render(); return; }   // P2 select r5
    if (t.matches('li[data-aspect], g.map-row')) { S.ui.aspectId = t.dataset.aspect === S.ui.aspectId ? null : t.dataset.aspect; render(); return; } // P2 select r6
    if (t.dataset.tab) { S.ui.tab = t.dataset.tab; renderTabs(); return; }
    if (t.dataset.delDoc) { if (confirm('Remove this document?')) { await api('DELETE', `/api/documents/${t.dataset.delDoc}`); await refresh(); } return; }
    if (t.dataset.delBank) { await api('DELETE', `/api/bank/${t.dataset.delBank}`); await refresh(); return; }
    if (t.dataset.rec) { R().recommendation = t.dataset.rec; renderTabs(); return; }                                     // P6 specify r19
    if (t.dataset.useDraft) { const r = R(); r.r22_1 = r.drafts.items[+t.dataset.useDraft]; r.r22_2 = r.r22_1; renderTabs(); return; } // P6 select r22_1
    if (t.dataset.verdict) { await verdict(t.dataset.verdict); return; }
    if (t.dataset.delMark) { const [k, i] = t.dataset.delMark.split(':'); R()[k].splice(+i, 1); renderTabs(); renderCenter(); return; }
    if (t.closest('#sel-toolbar')) { await selectionAction(act); return; }
    switch (act) {
      case 'edit-rubric': S.ui.editingRubric = true; renderRubric(); break;
      case 'cancel-rubric': S.ui.editingRubric = false; renderRubric(); break;
      case 'add-criterion': {
        const f = readRubricForm(); f.criteria.push({ id: '', name: '', description: '', scale: { min: 1, max: 5 } });
        S.data.rubric = f; renderRubric(); break;
      }
      case 'del-criterion': {
        const f = readRubricForm(); f.criteria.splice(+t.closest('.crit-fields').dataset.i, 1);
        S.data.rubric = f; renderRubric(); break;
      }
      case 'toggle-add-doc': S.ui.addingDoc = !S.ui.addingDoc; renderDocs(); break;
      case 'analyze': await analyze(); break;
      case 'compare': await compare(); break;
      case 'explain': await explain(); break;
      case 'drafts': await generateDrafts(); break;
    }
  } catch (e) { toast(e.message); }
});

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  try {
    if (f.id === 'rubric-form') { await api('PUT', '/api/rubric', readRubricForm()); S.ui.editingRubric = false; await refresh(); toast('Rubric saved — re-run the analysis to update review questions'); }
    if (f.id === 'doc-form') {
      const d = await api('POST', '/api/documents', { title: f.title.value, text: f.text.value });
      S.ui.addingDoc = false; S.ui.docId = d.id; await refresh();
    }
    if (f.id === 'bank-form') { await api('POST', '/api/bank', { recommendation: f.recommendation.value, text: f.text.value }); await refresh(); }
    if (f.id === 'scores-form') {                                                    // P5 -> r15
      const body = {};
      for (const c of S.data.rubric.criteria) if (f[c.id].dataset.set === 'true') body[c.id] = Number(f[c.id].value);
      await api('PUT', `/api/scores/${S.ui.docId}`, body); await refresh(); toast('Scores saved');
    }
  } catch (e) { toast(e.message); }
});

document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'review-editor') {                                                    // P6 modify r22_2, tool_1 evaluate r23
    const r = R(); r.r22_2 = t.value;
    const s = editScore(r.r22_1, r.r22_2);
    $('#edit-meter').style.width = `${(s * 100).toFixed(0)}%`; $('#edit-score').textContent = `${(s * 100).toFixed(0)}%`;
  }
  if (t.type === 'range' && t.closest('#scores-form')) { t.dataset.set = 'true'; t.nextElementSibling.textContent = t.value; }
});

document.addEventListener('change', async (ev) => {
  const t = ev.target;
  if (t.name === 'file' && t.files?.[0]) {
    const f = t.form, file = t.files[0];
    f.text.value = await file.text();
    if (!f.title.value) f.title.value = file.name.replace(/\.[^.]+$/, '');
  }
});

// Text selection in r7 -> r9 passage, r17/r18 marks
const toolbar = $('#sel-toolbar');
let pendingSelection = '';
function hideToolbar() { toolbar.hidden = true; }
document.addEventListener('selectionchange', () => { if (!window.getSelection()?.toString().trim()) hideToolbar(); });
$('#center').addEventListener('scroll', hideToolbar);
toolbar.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection while clicking toolbar buttons
document.addEventListener('mouseup', (ev) => {
  if (ev.target.closest('#sel-toolbar')) return;
  setTimeout(() => {
    const sel = window.getSelection();
    const text = sel?.toString().replace(/\s+/g, ' ').trim();
    if (!text || !sel.rangeCount || !$('#evidence-view').contains(sel.anchorNode)) { hideToolbar(); return; }
    pendingSelection = sel.toString().trim();
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    toolbar.style.left = `${rect.left + window.scrollX}px`;
    toolbar.style.top = `${rect.top + window.scrollY - 40}px`;
    toolbar.hidden = false;
  }, 0);
});
async function selectionAction(act) {
  const text = pendingSelection;
  hideToolbar(); window.getSelection()?.removeAllRanges();
  if (!text) return;
  if (act === 'strength' || act === 'weakness') {                                    // P6 [human select] r17*/r18*
    const r = R(); const list = act === 'strength' ? r.strengths : r.weaknesses;
    if (!list.includes(text)) list.push(text);
    S.ui.tab = 'review'; renderCenter(); renderTabs(); return;
  }
  P().text = text;                                                                   // P3 [human select] r9
  P().sim = { status: 'idle' }; P().expl = { status: 'idle' };
  if (act === 'compare') await compare();
  if (act === 'explain') await explain();
}

$('#reset').addEventListener('click', async () => {
  if (!confirm('Replace all data with the sample data?')) return;
  await api('POST', '/api/reset'); S.passage = {}; S.review = {}; await refresh();
});

refresh().then(() => { if (S.data.analysis?.status === 'running') pollAnalysis(); });
