// System X frontend. Each view is named after the process(es) of the design it realizes.
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);

const state = {
  session: null,          // server session view
  sessions: [],
  step: 'data',
  busy: null,             // label of a pending foreground request
  criteriaDraft: null,    // editable copy of criteria (process 1 modify / 3 specify / 10 modify)
  criteriaMode: null,     // 'infer' | 'manual'
  refineDraft: null,
  explanation: '',
  thresholdOn: false,
  threshold: 0.2,
  expanded: new Set(),
  newData: { name: '', prompt: '', data: '' },
};

const STEPS = [
  ['data', 'Pipeline data', 'prompt + input/output pairs'],
  ['gradefirst', 'Grade first', 'process 2 · optional'],
  ['criteria', 'Criteria', 'processes 1 & 3'],
  ['grade', 'Grade outputs', 'processes 4, 5 & 6'],
  ['report', 'Report card', 'processes 7 & 8'],
  ['table', 'Table View', 'process 9 · Multi-Eval'],
  ['refine', 'Refine', 'process 10'],
];

// ---------------------------------------------------------------- API
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
async function act(label, fn) {
  state.busy = label; render();
  try { return await fn(); }
  catch (e) { toast(e.message, true); }
  finally { state.busy = null; render(); }
}
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 5000);
}
function setSession(s) {
  state.session = s;
  localStorage.setItem('sessionId', s.id);
}
async function refreshSessions() {
  state.sessions = await api('GET', '/api/sessions');
  const sel = $('#session-select');
  sel.innerHTML = state.sessions.map((s) => `<option value="${s.id}">${esc(s.name)} · ${s.n_pairs} pairs${s.parent_id ? ' · refined' : ''}</option>`).join('') || '<option value="">(none)</option>';
  if (state.session) sel.value = state.session.id;
}

// ---------------------------------------------------------------- helpers
const pairById = (id) => state.session.pipeline_pairs.find((p) => p.id === id);
const critById = (id) => state.session.criteria.find((c) => c.id === id);
const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const running = (k) => state.session?.jobs?.[k]?.status === 'running';

function pairCard(p, extra = '') {
  const s = state.session;
  return `<div class="pair-card">
    <div class="pair-meta">Pair ${esc(p.id)}</div>
    <details class="prompt-ctx"><summary>Prompt sent to the pipeline</summary><pre>${esc(fill(s.prompt, p.vars))}</pre></details>
    <div class="vars">${Object.entries(p.vars).map(([k, v]) => `<div><span class="var-k">${esc(k)}</span> <span class="var-v">${esc(v)}</span></div>`).join('')}</div>
    <div class="output-label">LLM output</div>
    <div class="output">${esc(p.output)}</div>
    ${extra}
  </div>`;
}

function gradeControls(kind) {
  return `<div class="grade-controls">
    <button class="good" data-grade="good" data-kind="${kind}">👍 Good <kbd>G</kbd></button>
    <button class="bad" data-grade="bad" data-kind="${kind}">👎 Bad <kbd>B</kbd></button>
    <textarea id="explanation" placeholder="Optional: why is this output bad?" rows="2">${esc(state.explanation)}</textarea>
  </div>`;
}

function verdictChip(pass) {
  if (pass === true) return '<span class="chip pass">pass</span>';
  if (pass === false) return '<span class="chip fail">fail</span>';
  return '<span class="chip na">—</span>';
}

// ---------------------------------------------------------------- views
function viewData() {
  const s = state.session;
  const d = state.newData;
  const form = `<section class="card">
      <h2>New session</h2>
      <p class="hint">Paste the prompt template of your LLM pipeline (use <code>{variable}</code> placeholders) and its input/output pairs as JSON (array of objects with an <code>output</code> field) or CSV (with an <code>output</code> column). Other fields become template variables.</p>
      <label>Session name <input id="nd-name" value="${esc(d.name)}" placeholder="e.g. Product descriptions v3"></label>
      <label>Prompt template <textarea id="nd-prompt" rows="3">${esc(d.prompt)}</textarea></label>
      <label>Pipeline pairs (JSON or CSV) <textarea id="nd-data" rows="10" class="mono">${esc(d.data)}</textarea></label>
      <div class="row">
        <input type="file" id="nd-file" accept=".json,.csv,.txt">
        <button id="nd-sample" class="ghost">Load sample data</button>
        <span class="grow"></span>
        <button id="nd-create" class="primary">Create session</button>
      </div>
    </section>`;
  if (!s || state.showNewForm) return form;
  return `<section class="card">
      <h2>${esc(s.name)}</h2>
      <div class="kv"><span>Prompt template</span><pre>${esc(s.prompt)}</pre></div>
      <div class="kv"><span>Pipeline pairs</span><b>${s.pipeline_pairs.length}</b></div>
      ${s.parent_id ? `<div class="kv"><span>Refined from</span><a href="#" data-open="${s.parent_id}">previous session</a></div>` : ''}
      <div class="row"><span class="grow"></span>
        <button class="ghost" data-goto="gradefirst">Grade first</button>
        <button class="primary" data-goto="criteria">Specify criteria →</button></div>
    </section>
    <section class="card"><h3>Pairs</h3>${pairsTable(s.pipeline_pairs.slice(0, 50))}</section>`;
}

function pairsTable(pairs) {
  const vars = [...new Set(pairs.flatMap((p) => Object.keys(p.vars)))];
  return `<div class="table-wrap"><table><thead><tr><th>id</th>${vars.map((v) => `<th>${esc(v)}</th>`).join('')}<th>output</th></tr></thead>
    <tbody>${pairs.map((p) => `<tr><td>${p.id}</td>${vars.map((v) => `<td>${esc(p.vars[v] ?? '')}</td>`).join('')}<td class="out">${esc(p.output)}</td></tr>`).join('')}</tbody></table></div>`;
}

// Process 2 — Grade outputs before criteria specification
function viewGradeFirst() {
  const s = state.session;
  const n = s.preliminary_grades.length;
  const p = s.preliminary_pair_id && pairById(s.preliminary_pair_id);
  const allDone = n >= s.pipeline_pairs.length;
  return `<section class="card">
    <h2>Grade first</h2>
    <p class="hint">Grade a few outputs before writing criteria. Your grades and explanations inform the criteria suggestions. Grade at least 5 outputs to continue.</p>
    <div class="progress-line"><div class="bar"><i style="width:${Math.min(100, (n / 5) * 100)}%"></i></div><span>${n} graded${n < 5 ? ` · ${5 - n} more to continue` : ''}</span></div>
    ${p ? pairCard(p, gradeControls('preliminary')) : allDone ? '<p>All outputs graded.</p>' : '<button class="primary" id="pf-start">Show an output to grade</button>'}
    <div class="row"><span class="grow"></span><button class="primary" id="pf-continue" ${n < 5 ? 'disabled' : ''}>Continue to criteria suggestions →</button></div>
  </section>
  ${n ? `<section class="card"><h3>Your grades</h3>${gradeList(s.preliminary_grades)}</section>` : ''}`;
}

function gradeList(grades) {
  return `<ul class="grade-list">${grades.map((g) => { const p = pairById(g.pair_id); return `<li><span class="chip ${g.grade === 'good' ? 'pass' : 'fail'}">${g.grade}</span> <b>${g.pair_id}</b> <span class="muted">${esc((p?.output || '').slice(0, 90))}…</span>${g.explanation ? `<div class="expl">“${esc(g.explanation)}”</div>` : ''}</li>`; }).join('')}</ul>`;
}

// Processes 1 and 3 — infer or manually specify criteria; human modify
function viewCriteria() {
  const s = state.session;
  if (!state.criteriaDraft) {
    if (s.criteria.length) { state.criteriaDraft = s.criteria.map((c) => ({ ...c })); state.criteriaMode = s.criteria_source === 'manual' ? 'manual' : 'infer'; }
  }
  const mode = state.criteriaMode;
  const chooser = `<div class="mode-chooser">
      <button data-mode="infer" class="${mode === 'infer' ? 'on' : ''}"><b>Infer</b><span>Suggest criteria from the prompt${s.preliminary_grades.length ? ' and your grades' : ''}</span></button>
      <button data-goto="gradefirst"><b>Grade first</b><span>Grade some outputs, then get suggestions (${s.preliminary_grades.length} graded)</span></button>
      <button data-mode="manual" class="${mode === 'manual' ? 'on' : ''}"><b>Manual</b><span>Write your own criteria</span></button>
    </div>`;
  let body = '';
  if (mode === 'infer' && !state.criteriaDraft) {
    body = `<p class="hint">The model will propose criteria and recommend code- or LLM-based implementations.</p><button class="primary" id="cr-infer">Suggest criteria</button>`;
  } else if (state.criteriaDraft) {
    body = criteriaEditor(state.criteriaDraft, 'cr') + `<div class="row">
      ${mode === 'infer' ? '<button class="ghost" id="cr-infer">↻ Suggest again</button>' : ''}
      <span class="grow"></span>
      <span class="muted">${state.criteriaDraft.filter((c) => c.selected).length} selected</span>
      <button class="primary" id="cr-implement" ${running('implement') ? 'disabled' : ''}>Implement selected criteria →</button></div>`;
  }
  return `<section class="card"><h2>Evaluation criteria</h2>${chooser}${body}</section>
    ${s.code_assertions.length || s.grader_prompts.length ? '<p class="hint">Implementing again replaces the current candidate assertions and results; your grades are kept.</p>' : ''}`;
}

function criteriaEditor(list, prefix) {
  return `<div class="criteria" data-editor="${prefix}">
    ${list.map((c, i) => `<div class="criterion ${c.selected ? '' : 'off'}" data-i="${i}">
      <input type="checkbox" data-f="selected" ${c.selected ? 'checked' : ''} title="Include this criterion">
      <div class="crit-main">
        <input data-f="name" value="${esc(c.name)}" placeholder="Criterion name">
        <textarea data-f="description" rows="2" placeholder="What does a passing output do?">${esc(c.description)}</textarea>
      </div>
      <div class="seg" role="group" aria-label="Evaluator">
        <button data-f="evaluator" data-v="code" class="${c.evaluator === 'code' ? 'on' : ''}">Code</button>
        <button data-f="evaluator" data-v="llm" class="${c.evaluator === 'llm' ? 'on' : ''}">LLM</button>
      </div>
      <button class="icon" data-del="${i}" title="Remove">✕</button>
    </div>`).join('')}
    <button class="ghost add" data-add="${prefix}">+ Add criterion</button>
  </div>`;
}

// Processes 4, 5, 6 — implementation progress + adaptive grading
function viewGrade() {
  const s = state.session;
  if (!s.criteria.length) return `<section class="card"><h2>Grade outputs</h2><p>Specify criteria first.</p><button data-goto="criteria" class="primary">Go to criteria</button></section>`;
  const job = s.jobs.implement;
  if (!job) return `<section class="card"><h2>Grade outputs</h2><p>Implement your criteria to generate candidate assertions.</p><button data-goto="criteria" class="primary">Go to criteria</button></section>`;
  const n = s.human_grades.length, total = s.pipeline_pairs.length;
  const p = s.sampled_pair_id && pairById(s.sampled_pair_id);
  const allGraded = n >= total;
  const verdictsHere = p ? candidateVerdicts(p.id) : '';
  const conf = p ? s.stats.output_confidences[p.id] : null;
  const grader = s.grading_stopped || allGraded
    ? `<p>${allGraded ? 'All outputs are graded.' : 'Grading stopped.'} ${s.grading_stopped ? '<button class="ghost" id="gr-resume">Resume grading</button>' : ''}</p>`
    : p ? pairCard(p, `<div class="est">Estimated ${conf >= 0.5 ? 'bad' : 'good'} by the candidate assertions (P(bad) ≈ ${pct(conf)})</div>${verdictsHere}${gradeControls('adaptive')}`)
      : `<button class="primary" id="gr-start">Start grading</button>`;
  return `<div class="grade-layout">
    <section class="card">
      <h2>Grade outputs</h2>
      ${jobBar(job, 'Generating and running candidate assertions')}
      <p class="hint">The system shows outputs it predicts to be bad and good in turn. Your grades decide which candidate assertion is kept for each criterion. Stop whenever you like.</p>
      <div class="progress-line"><div class="bar"><i style="width:${(n / total) * 100}%"></i></div><span>${n} / ${total} graded · ${s.human_grades.filter((g) => g.grade === 'bad').length} bad</span></div>
      ${grader}
      <div class="row"><span class="grow"></span><button class="primary" id="gr-finish" ${running('implement') ? 'title="Candidates are still running; selection will use the results so far"' : ''}>Stop grading &amp; select assertions →</button></div>
    </section>
    <aside class="card candidates">
      <h3>Candidate assertions</h3>
      ${candidatesPanel()}
    </aside>
  </div>`;
}

function jobBar(job, label) {
  if (!job) return '';
  const done = job.status !== 'running';
  return `<div class="job ${job.status}">
    ${done ? '' : '<span class="spinner"></span>'}
    <span>${label}: ${job.done}/${job.total} ${done ? (job.status === 'error' ? `failed — ${esc(job.error || '')}` : 'done') : 'running…'}</span>
    ${job.errors?.length ? `<details><summary>${job.errors.length} problem(s)</summary><ul>${job.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></details>` : ''}
  </div>`;
}

function resultsFor(pairId) {
  const s = state.session;
  const m = new Map();
  for (const r of [...s.code_results, ...s.llm_results]) if (r.pair_id === pairId) m.set(r.assertion_id, r.pass);
  return m;
}

function candidateVerdicts(pairId) {
  const s = state.session;
  const res = resultsFor(pairId);
  const rows = s.criteria.filter((c) => c.selected).map((c) => {
    const cands = [...s.code_assertions, ...s.grader_prompts].filter((a) => a.criterion_id === c.id);
    return `<tr><td>${esc(c.name)} <span class="tag">${c.evaluator}</span></td><td>${cands.length ? cands.map((a) => verdictChip(res.get(a.id))).join(' ') : '<span class="muted">pending…</span>'}</td></tr>`;
  });
  return `<table class="verdicts"><thead><tr><th>Criterion</th><th>Candidate verdicts</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function candidatesPanel() {
  const s = state.session;
  return s.criteria.filter((c) => c.selected).map((c) => {
    const cands = c.evaluator === 'code' ? s.code_assertions.filter((a) => a.criterion_id === c.id) : s.grader_prompts.filter((a) => a.criterion_id === c.id);
    return `<div class="cand-group"><div class="cand-head">${esc(c.name)} <span class="tag">${c.evaluator}</span></div>
      ${cands.length ? cands.map((a, i) => {
        const al = s.stats.assertion_alignments[a.id] || {};
        const sel = s.stats.assertion_selectivities[a.id];
        const open = state.expanded.has(a.id);
        return `<div class="cand">
          <button class="link" data-toggle="${a.id}">${open ? '▾' : '▸'} Candidate ${i + 1}</button>
          ${a.error ? `<span class="chip fail" title="${esc(a.error)}">error</span>` : ''}
          <div class="metrics">
            <span title="Pass rate across all outputs">pass ${pct(sel)}</span>
            <span title="Share of bad-graded outputs this assertion fails">cov ${pct(al.coverage)}</span>
            <span title="Share of good-graded outputs this assertion fails">FFR ${pct(al.ffr)}</span>
            <span class="align-bar" title="Alignment = harmonic mean of coverage and 1−FFR"><i style="width:${(al.alignment ?? 0) * 100}%"></i></span>
          </div>
          ${open ? `<pre class="code">${esc(a.code || a.prompt)}</pre>${a.error ? `<div class="err">${esc(a.error)}</div>` : ''}` : ''}
        </div>`;
      }).join('') : `<div class="muted">${running('implement') ? '<span class="spinner"></span> generating…' : 'no candidates'}</div>`}
    </div>`;
  }).join('');
}

// Processes 7 and 8 — selection with FFR threshold + report card
function viewReport() {
  const s = state.session;
  const controls = `<section class="card">
    <h2>Select assertions</h2>
    <p class="hint">For each criterion, the candidate most aligned with your grades is selected. Optionally cap the false failure rate (the share of outputs you graded good that an assertion fails).</p>
    <div class="row threshold">
      <label class="inline"><input type="checkbox" id="th-on" ${state.thresholdOn ? 'checked' : ''}> Limit false failure rate to</label>
      <input type="range" id="th" min="0" max="1" step="0.05" value="${state.threshold}" ${state.thresholdOn ? '' : 'disabled'}>
      <b id="th-val">${pct(state.threshold)}</b>
      <span class="grow"></span>
      <button class="primary" id="sel-run" ${s.human_grades.length ? '' : 'disabled title="Grade some outputs first"'}>${s.selected_assertions.length ? 'Re-select' : 'Select assertions'}</button>
    </div>
    ${running('implement') ? '<p class="warn">Candidate assertions are still running; selection uses the results available now.</p>' : ''}
  </section>`;
  if (!s.report) return controls;
  return controls + renderReport(s) + `<div class="row"><span class="grow"></span><button class="primary" data-goto="table">Return to toolkit: run Multi-Eval →</button></div>`;
}

// Process 8 — [tool_3 translate]: alignment_metrics + confusion_matrices -> alignment_report (visual)
function renderReport(s) {
  const { alignment_metrics: m, confusion_matrices: cms } = s.report;
  const a = m.aggregate;
  const tile = (label, v, hint, good = true) => `<div class="tile"><div class="tile-v ${v == null ? '' : (good ? v >= 0.7 : v <= 0.2) ? 'ok' : 'meh'}">${pct(v)}</div><div class="tile-l">${label}</div><div class="tile-h">${hint}</div></div>`;
  return `<section class="card report">
    <h2>Report card</h2>
    <p class="hint">Based on ${m.n_graded} graded outputs (${m.n_bad} bad). An output fails the evaluator set if any selected assertion fails it.</p>
    <div class="tiles">
      ${tile('Alignment', a.alignment, 'harmonic mean of coverage and 1−FFR')}
      ${tile('Coverage', a.coverage, 'bad outputs caught')}
      ${tile('False failure rate', a.ffr, 'good outputs wrongly failed', false)}
    </div>
    <div class="crit-reports">
      ${s.selected_assertions.map((sel, i) => {
        const pc = m.per_criterion[i]; const cm = cms[i];
        return `<div class="crit-report">
          <div class="cr-head"><b>${esc(sel.criterion_name)}</b> <span class="tag">${sel.kind}</span>${sel.threshold_met ? '' : ' <span class="chip fail" title="No candidate met the FFR threshold; the lowest-FFR one is shown">threshold not met</span>'}</div>
          <div class="cr-body">
            <div class="bars">
              ${bar('Alignment', pc.alignment)}${bar('Coverage', pc.coverage)}${bar('FFR', pc.ffr, true)}
            </div>
            ${confusion(cm)}
          </div>
          <details><summary>Selected ${sel.kind === 'code' ? 'function' : 'grader prompt'}</summary><pre class="code">${esc(sel.code || sel.prompt)}</pre></details>
        </div>`;
      }).join('')}
    </div>
  </section>`;
}
function bar(label, v, inverse = false) {
  return `<div class="hbar"><span>${label}</span><div class="track"><i class="${inverse ? 'inv' : ''}" style="width:${(v ?? 0) * 100}%"></i></div><b>${pct(v)}</b></div>`;
}
function confusion(cm) {
  const max = Math.max(1, cm.bad_fail, cm.bad_pass, cm.good_fail, cm.good_pass);
  const cell = (n, ok) => `<td class="${ok ? 'cm-ok' : 'cm-bad'}" style="--a:${0.15 + 0.85 * (n / max)}">${n}</td>`;
  return `<table class="cm"><thead><tr><th></th><th>assertion fails</th><th>assertion passes</th></tr></thead><tbody>
    <tr><th>graded bad</th>${cell(cm.bad_fail, true)}${cell(cm.bad_pass, false)}</tr>
    <tr><th>graded good</th>${cell(cm.good_fail, false)}${cell(cm.good_pass, true)}</tr></tbody></table>`;
}

// Process 9 — Multi-Eval + Table View (tool_3 compose)
function viewTable() {
  const s = state.session;
  if (!s.selected_assertions.length) return `<section class="card"><h2>Table View</h2><p>Select assertions on the report card first.</p><button class="primary" data-goto="report">Go to report card</button></section>`;
  const job = s.jobs.multieval;
  const head = `<section class="card">
    <h2>Multi-Eval</h2>
    <p class="hint">Runs the ${s.selected_assertions.length} selected evaluators (${s.selected_assertions.filter((a) => a.kind === 'code').length} code, ${s.selected_assertions.filter((a) => a.kind === 'llm').length} LLM) across all ${s.pipeline_pairs.length} pipeline outputs.</p>
    <div class="row">${jobBar(job, 'Multi-Eval')}<span class="grow"></span><button class="primary" id="me-run" ${running('multieval') ? 'disabled' : ''}>▶ Run Multi-Eval</button></div>
  </section>`;
  if (!s.evaluation_results.length) return head;
  return head + `<section class="card">${renderTable(s)}<div class="row"><span class="grow"></span><button class="ghost" data-goto="refine">Refine criteria in a new session →</button></div></section>`;
}

/** evaluation_results_1 + pipeline_pairs_1 -> evaluation_table_1 */
function renderTable(s) {
  const crits = s.selected_assertions;
  const vars = [...new Set(s.pipeline_pairs.flatMap((p) => Object.keys(p.vars)))];
  const res = new Map(s.evaluation_results.map((r) => [`${r.pair_id}|${r.criterion_id}`, r]));
  const grade = new Map(s.human_grades.map((g) => [g.pair_id, g.grade]));
  const rate = (cid) => { const rs = s.evaluation_results.filter((r) => r.criterion_id === cid && r.pass != null); return rs.length ? rs.filter((r) => r.pass).length / rs.length : null; };
  return `<h2>Table View</h2><div class="table-wrap"><table class="eval-table"><thead><tr><th>id</th>${vars.map((v) => `<th>${esc(v)}</th>`).join('')}<th>output</th><th>your grade</th>
      ${crits.map((c) => `<th class="crit-col">${esc(c.criterion_name)}<div class="muted">${c.kind} · ${pct(rate(c.criterion_id))} pass</div></th>`).join('')}</tr></thead>
    <tbody>${s.pipeline_pairs.map((p) => `<tr><td>${p.id}</td>${vars.map((v) => `<td>${esc(p.vars[v] ?? '')}</td>`).join('')}<td class="out">${esc(p.output)}</td>
      <td>${grade.has(p.id) ? `<span class="chip ${grade.get(p.id) === 'good' ? 'pass' : 'fail'}">${grade.get(p.id)}</span>` : ''}</td>
      ${crits.map((c) => { const r = res.get(`${p.id}|${c.criterion_id}`); return `<td title="${esc(r?.error || '')}">${verdictChip(r?.pass ?? null)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// Process 10 — refine criteria, start a new session
function viewRefine() {
  const s = state.session;
  if (!s.criteria.length) return `<section class="card"><h2>Refine</h2><p>No criteria yet.</p></section>`;
  if (!state.refineDraft) state.refineDraft = s.criteria.map((c) => ({ ...c }));
  const sel = new Map(s.selected_assertions.map((a) => [a.criterion_id, a]));
  const failRate = (cid) => { const rs = s.evaluation_results.filter((r) => r.criterion_id === cid && r.pass != null); return rs.length ? 1 - rs.filter((r) => r.pass).length / rs.length : null; };
  return `<section class="card">
    <h2>Refine criteria</h2>
    <p class="hint">Revise criteria or add new ones based on what you observed. They are submitted in a new session (same prompt and pipeline pairs) for assertion synthesis and alignment.</p>
    <table class="summary"><thead><tr><th>Current criterion</th><th>Selected assertion</th><th>Alignment</th><th>Fail rate in Table View</th></tr></thead><tbody>
      ${s.criteria.filter((c) => c.selected).map((c) => `<tr><td>${esc(c.name)}</td><td>${sel.get(c.id) ? sel.get(c.id).kind : '—'}</td><td>${pct(sel.get(c.id)?.alignment)}</td><td>${pct(failRate(c.id))}</td></tr>`).join('')}
    </tbody></table>
    ${criteriaEditor(state.refineDraft, 'rf')}
    <div class="row"><span class="grow"></span><button class="primary" id="rf-submit">Start new session with these criteria →</button></div>
  </section>`;
}

// ---------------------------------------------------------------- render
function render() {
  const s = state.session;
  $('#steps').innerHTML = STEPS.map(([k, label, sub], i) => {
    const disabled = !s && k !== 'data';
    return `<button class="step ${state.step === k ? 'on' : ''}" data-goto="${k}" ${disabled ? 'disabled' : ''}><span class="num">${i + 1}</span><span><b>${label}</b><small>${sub}</small></span></button>`;
  }).join('');
  const views = { data: viewData, gradefirst: viewGradeFirst, criteria: viewCriteria, grade: viewGrade, report: viewReport, table: viewTable, refine: viewRefine };
  const v = !s && state.step !== 'data' ? viewData : views[state.step];
  $('#main').innerHTML = (state.busy ? `<div class="busy"><span class="spinner"></span> ${esc(state.busy)}…</div>` : '') + v();
}

// ---------------------------------------------------------------- events
function editorList(prefix) { return prefix === 'rf' ? state.refineDraft : state.criteriaDraft; }

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'explanation') state.explanation = t.value;
  if (t.id === 'nd-name') state.newData.name = t.value;
  if (t.id === 'nd-prompt') state.newData.prompt = t.value;
  if (t.id === 'nd-data') state.newData.data = t.value;
  if (t.id === 'th') { state.threshold = Number(t.value); $('#th-val').textContent = pct(state.threshold); }
  const ed = t.closest('[data-editor]');
  if (ed && t.dataset.f && t.type !== 'checkbox') editorList(ed.dataset.editor)[Number(t.closest('.criterion').dataset.i)][t.dataset.f] = t.value;
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  const ed = t.closest('[data-editor]');
  if (ed && t.dataset.f === 'selected') { editorList(ed.dataset.editor)[Number(t.closest('.criterion').dataset.i)].selected = t.checked; render(); }
  if (t.id === 'th-on') { state.thresholdOn = t.checked; render(); }
  if (t.id === 'nd-file' && t.files[0]) { state.newData.data = await t.files[0].text(); render(); }
  if (t.id === 'session-select' && t.value) openSession(t.value);
});

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, a');
  if (!t) return;
  const s = state.session;
  if (t.tagName === 'A' && t.dataset.open) { e.preventDefault(); return openSession(t.dataset.open); }
  if (t.dataset.goto) {
    state.step = t.dataset.goto; state.showNewForm = false;
    if (state.step === 'gradefirst' && s && !s.preliminary_pair_id && s.preliminary_grades.length < s.pipeline_pairs.length) await act('Picking an output', async () => setSession(await api('POST', `/api/sessions/${s.id}/preliminary/next`)));
    if (state.step === 'grade' && s && s.jobs.implement && !s.sampled_pair_id && !s.grading_stopped) await act('Picking an output', async () => setSession(await api('POST', `/api/sessions/${s.id}/grading/next`)));
    return render();
  }
  if (t.id === 'new-session') { state.showNewForm = true; state.step = 'data'; return render(); }

  // criteria editor (shared by processes 1, 3, 10)
  const ed = t.closest('[data-editor]');
  if (ed) {
    const list = editorList(ed.dataset.editor);
    if (t.dataset.f === 'evaluator') { list[Number(t.closest('.criterion').dataset.i)].evaluator = t.dataset.v; return render(); }
    if (t.dataset.del != null) { list.splice(Number(t.dataset.del), 1); return render(); }
    if (t.dataset.add) { list.push({ name: '', description: '', evaluator: 'llm', selected: true }); render(); const all = document.querySelectorAll(`[data-editor="${t.dataset.add}"] [data-f="name"]`); all[all.length - 1]?.focus(); return; }
  }

  switch (t.id) {
    case 'nd-sample': {
      const sample = await api('GET', '/api/sample');
      state.newData = { name: sample.name, prompt: sample.prompt, data: JSON.stringify(sample.pairs, null, 1) };
      return render();
    }
    case 'nd-create':
      return act('Creating session', async () => {
        const n = await api('POST', '/api/sessions', state.newData);
        resetDrafts(); setSession(n); state.showNewForm = false; state.newData = { name: '', prompt: '', data: '' };
        await refreshSessions(); state.step = 'data';
      });
    case 'pf-start':
      return act('Picking an output', async () => setSession(await api('POST', `/api/sessions/${s.id}/preliminary/next`)));
    case 'pf-continue':
      state.step = 'criteria'; state.criteriaMode = 'infer'; state.criteriaDraft = null;
      return inferCriteria();
    case 'cr-infer':
      return inferCriteria();
    case 'cr-implement': {
      const draft = state.criteriaDraft;
      if (draft.some((c) => !c.name.trim())) return toast('Every criterion needs a name', true);
      return act('Starting implementation', async () => {
        await api('PUT', `/api/sessions/${s.id}/criteria`, { criteria: draft, source: state.criteriaMode });
        let n = await api('POST', `/api/sessions/${s.id}/implement`);
        n = await api('POST', `/api/sessions/${s.id}/grading/next`);
        setSession(n); state.criteriaDraft = n.criteria.map((c) => ({ ...c })); state.step = 'grade'; poll();
      });
    }
    case 'gr-start':
    case 'gr-resume':
      return act('Picking an output', async () => { setSession(await api('POST', `/api/sessions/${s.id}/grading/next`)); state.session.grading_stopped = false; });
    case 'gr-finish':
      return act('Selecting assertions', async () => {
        await api('POST', `/api/sessions/${s.id}/grading/stop`);
        setSession(await api('POST', `/api/sessions/${s.id}/select`, { false_failure_threshold: state.thresholdOn ? state.threshold : null }));
        state.step = 'report';
      });
    case 'sel-run':
      return act('Selecting assertions', async () => setSession(await api('POST', `/api/sessions/${s.id}/select`, { false_failure_threshold: state.thresholdOn ? state.threshold : null })));
    case 'me-run':
      return act('Starting Multi-Eval', async () => { setSession(await api('POST', `/api/sessions/${s.id}/multieval`)); poll(); });
    case 'rf-submit': {
      const draft = state.refineDraft.filter((c) => c.name.trim());
      if (!draft.length) return toast('Add at least one criterion', true);
      return act('Creating new session', async () => {
        const n = await api('POST', `/api/sessions/${s.id}/refine`, { criteria: draft });
        resetDrafts(); setSession(n); await refreshSessions(); state.step = 'criteria'; state.criteriaMode = 'manual';
        toast('New session created with your refined criteria. Review them and implement.');
      });
    }
  }
  if (t.dataset.grade) return submitGrade(t.dataset.kind, t.dataset.grade);
  if (t.dataset.mode) { state.criteriaMode = t.dataset.mode; if (t.dataset.mode === 'manual' && !state.criteriaDraft) state.criteriaDraft = [{ name: '', description: '', evaluator: 'code', selected: true }]; return render(); }
  if (t.dataset.toggle) { state.expanded.has(t.dataset.toggle) ? state.expanded.delete(t.dataset.toggle) : state.expanded.add(t.dataset.toggle); return render(); }
});

document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const btn = e.key === 'g' ? $('button[data-grade="good"]') : e.key === 'b' ? $('button[data-grade="bad"]') : null;
  if (btn) btn.click();
});

async function inferCriteria() {
  const s = state.session;
  await act('Suggesting criteria (model_1)', async () => {
    const n = await api('POST', `/api/sessions/${s.id}/criteria/infer`);
    setSession(n);
    state.criteriaMode = 'infer';
    state.criteriaDraft = n.criteria_1.map((c) => ({ ...c }));
  });
}

async function submitGrade(kind, grade) {
  const s = state.session;
  const pairId = kind === 'preliminary' ? s.preliminary_pair_id : s.sampled_pair_id;
  const explanation = state.explanation;
  state.explanation = '';
  await act('Saving grade', async () => setSession(await api('POST', `/api/sessions/${s.id}/${kind === 'preliminary' ? 'preliminary' : 'grading'}/grade`, { pair_id: pairId, grade, explanation })));
}

function resetDrafts() { state.criteriaDraft = null; state.refineDraft = null; state.criteriaMode = null; state.explanation = ''; state.expanded.clear(); }

async function openSession(id) {
  try {
    resetDrafts();
    setSession(await api('GET', `/api/sessions/${id}`));
    state.showNewForm = false;
    state.step = state.session.selected_assertions.length ? 'report' : state.session.criteria.length ? 'grade' : 'data';
    await refreshSessions(); render(); poll();
  } catch (e) { toast(e.message, true); }
}

// Poll while background jobs (processes 4/5 and 9) run. Skip re-render while the user is typing.
let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    while (state.session && (running('implement') || running('multieval'))) {
      await new Promise((r) => setTimeout(r, 1500));
      const n = await api('GET', `/api/sessions/${state.session.id}`).catch(() => null);
      if (!n || n.id !== state.session?.id) continue;
      setSession(n);
      const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) && $('#main').contains(document.activeElement);
      if (!typing && !state.busy) render();
    }
  } finally { polling = false; }
  if (!state.busy) render();
}

(async function init() {
  await refreshSessions();
  // Deep link: #<session id>/<step>
  const [hashId, hashStep] = location.hash.slice(1).split('/');
  const last = hashId || localStorage.getItem('sessionId');
  if (last && state.sessions.some((s) => s.id === last)) {
    await openSession(last);
    if (hashStep && STEPS.some(([k]) => k === hashStep)) { state.step = hashStep; render(); }
  } else render();
})();
