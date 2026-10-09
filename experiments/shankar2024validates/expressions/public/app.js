// System X frontend. Each tab hosts the human steps of one or more processes in design.json.
let S = null;               // server state (representations) + S.derived
let tab = 'data';
const ui = {                // view-only state
  suggestionDraft: null,    // editable copy of criteria_1 during process 1 [human modify]
  refineDraft: null,        // editable copy of criteria during process 10 [human modify]
  editDraft: null,          // editable copy of current criteria (process 3 / ad-hoc edits)
  threshold: null,
  busy: null,
};

const TABS = [
  ['data', 'Data & prompt', s => s.pipeline_pairs.length > 0],
  ['grade', 'Grade outputs', s => Object.keys(s.preliminary_grades).length > 0],
  ['criteria', 'Criteria', s => s.criteria.length > 0],
  ['assertions', 'Assertions', s => s.code_assertions.length + s.grader_prompts.length > 0],
  ['align', 'Grade & align', s => Object.keys(s.derived.human_grades).length > 0 && (s.code_results.length + s.llm_results.length) > 0],
  ['select', 'Select & report', s => s.selected_assertions.length > 0],
  ['run', 'Run & refine', s => !!s.evaluation_table],
];

// ---------- helpers ----------
const $ = sel => document.querySelector(sel);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = v => (v == null ? '–' : `${Math.round(v * 100)}%`);
const bar = (v, cls = '') => `<span class="bar ${cls}" title="${pct(v)}"><span style="width:${v == null ? 0 : Math.round(v * 100)}%"></span></span> <span class="small">${pct(v)}</span>`;
const pairById = id => S.pipeline_pairs.find(p => p.id === id);
const allCandidates = () => [...S.code_assertions, ...S.grader_prompts];
const critName = id => S.criteria.find(c => c.id === id)?.name || '(removed criterion)';

function highlightJs(code) {
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(function|return|const|let|var|if|else|for|while|of|in|new|true|false|null|undefined|typeof|try|catch|throw)\b|\b(\d+(?:\.\d+)?)\b/g;
  let out = '', last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const cls = m[1] ? 'com' : m[2] ? 'str' : m[3] ? 'kw' : 'num';
    out += `<span class="${cls}">${esc(m[0])}</span>`;
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
}

async function api(path, body, busyText) {
  if (busyText) setBusy(busyText);
  try {
    const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    S = data; showError(null);
    return true;
  } catch (e) { showError(e.message); return false; }
  finally { if (busyText) setBusy(null); render(); }
}
function setBusy(t) { ui.busy = t; $('#busy').hidden = !t; $('#busy-text').textContent = t || ''; if (t) document.querySelectorAll('[data-model]').forEach(b => (b.disabled = true)); }
function showError(msg) { $('#error').hidden = !msg; $('#error').textContent = msg || ''; }

function parseCsv(text) {
  const rows = []; let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(x => x.trim()));
  const idx = k => head.findIndex(h => h.trim().toLowerCase() === k);
  if (idx('output') < 0) throw new Error('CSV needs an "output" column (and optionally "input" and "id")');
  return body.map((r, i) => ({ id: idx('id') >= 0 ? r[idx('id')] : `p${i + 1}`, input: idx('input') >= 0 ? r[idx('input')] : '', output: r[idx('output')] }));
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

// ---------- views ----------
function viewData() {
  const s = S;
  return `
  <div class="row">
    <div class="card">
      <h2>Pipeline prompt <span class="muted small">(prompt)</span></h2>
      <p class="hint">The prompt template of the LLM pipeline whose outputs you want to evaluate.</p>
      <textarea id="prompt" rows="9">${esc(s.prompt)}</textarea>
      <div style="margin-top:8px"><button class="btn" data-action="save-prompt">Save prompt</button></div>
    </div>
    <div class="card">
      <h2>Import input/output pairs <span class="muted small">(pipeline_pairs)</span></h2>
      <p class="hint">JSON: <code>{"prompt": "...", "pairs": [{"id","input","output"}]}</code> or a list of pairs. CSV: columns <code>id,input,output</code>. Importing starts a new project.</p>
      <input type="file" id="file" accept=".json,.csv">
      <div style="margin-top:10px; display:flex; gap:8px">
        <button class="btn" data-action="load-sample">Load sample data</button>
        <button class="btn" data-action="reset">Reset project</button>
      </div>
    </div>
  </div>
  <div class="card">
    <h2>${s.pipeline_pairs.length} pairs</h2>
    ${s.pipeline_pairs.length ? `<div class="scroll"><table><tr><th>id</th><th>input</th><th>output</th><th>grade</th></tr>
      ${s.pipeline_pairs.map(p => { const g = s.derived.human_grades[p.id]; return `<tr><td class="mono">${esc(p.id)}</td><td class="clip"><div>${esc(p.input)}</div></td><td class="clip"><div>${esc(p.output)}</div></td><td>${g ? `<span class="pill ${g.grade}">${g.grade}</span>` : ''}</td></tr>`; }).join('')}
    </table></div>` : '<p class="muted">No data yet. Import a file or load the sample.</p>'}
  </div>`;
}

function pairBox(p) {
  return `<div class="pair"><div><div class="label">Input</div><div class="box">${esc(p.input)}</div></div><div><div class="label">Output</div><div class="box">${esc(p.output)}</div></div></div>`;
}

// Process 2: tool_1 select → preliminary_pair, human evaluate, back to start.
function viewGrade() {
  const s = S, p = s.derived.preliminary_pair;
  const graded = Object.entries(s.preliminary_grades);
  return `
  <div class="card">
    <h2>Grade outputs <span class="muted small">(preliminary_grades)</span></h2>
    <p class="hint">Grade a few outputs before writing criteria. Your grades and notes inform the suggested criteria. ${graded.length}/${s.pipeline_pairs.length} graded.</p>
    ${!s.pipeline_pairs.length ? '<p class="muted">Import pairs first.</p>' : p ? `
      <div class="muted small">Pair <span class="mono">${esc(p.id)}</span></div>
      ${pairBox(p)}
      <div style="margin-top:10px"><input type="text" id="note" placeholder="Optional note: why is this good or bad?"></div>
      <div style="margin-top:10px; display:flex; gap:8px">
        <button class="btn good" data-action="pgrade" data-id="${esc(p.id)}" data-grade="good">👍 Good</button>
        <button class="btn bad" data-action="pgrade" data-id="${esc(p.id)}" data-grade="bad">👎 Bad</button>
        <button class="btn" data-action="goto" data-tab="criteria" style="margin-left:auto">Done grading → Criteria</button>
      </div>` : '<p>All outputs are graded. <button class="link" data-action="goto" data-tab="criteria">Continue to criteria →</button></p>'}
  </div>
  ${graded.length ? `<div class="card"><h3>Graded</h3><table><tr><th>pair</th><th>output</th><th>grade</th><th>note</th><th></th></tr>
    ${graded.map(([id, g]) => `<tr><td class="mono">${esc(id)}</td><td class="clip"><div>${esc(pairById(id)?.output)}</div></td><td><span class="pill ${g.grade}">${g.grade}</span></td><td>${esc(g.note)}</td><td><button class="link" data-action="pgrade" data-id="${esc(id)}" data-grade="">undo</button></td></tr>`).join('')}
  </table></div>` : ''}`;
}

function critEditor(list, draftKey) {
  return list.map((c, i) => `
    <div class="crit ${c.include === false ? 'off' : ''}">
      <div class="grid">
        <input type="text" value="${esc(c.name)}" data-draft="${draftKey}" data-i="${i}" data-field="name" placeholder="name">
        <textarea rows="2" data-draft="${draftKey}" data-i="${i}" data-field="description" placeholder="what a passing output does">${esc(c.description)}</textarea>
        <div class="toggle">${['code', 'llm'].map(k => `<button class="${c.implementation === k ? 'on' : ''}" data-action="impl" data-draft="${draftKey}" data-i="${i}" data-impl="${k}">${k === 'code' ? 'Code' : 'LLM'}</button>`).join('')}</div>
        <div>${draftKey === 'suggestionDraft'
          ? `<label class="small"><input type="checkbox" data-action="include" data-i="${i}" ${c.include === false ? '' : 'checked'}> keep</label>`
          : `<button class="link" data-action="remove" data-draft="${draftKey}" data-i="${i}">remove</button>`}</div>
      </div>
    </div>`).join('');
}

// Process 1 (model_1 generate, human modify) and process 3 (human specify).
function viewCriteria() {
  const s = S;
  if (ui.suggestionDraft == null && s.criteria_suggestions.length) ui.suggestionDraft = s.criteria_suggestions.map(c => ({ ...c, include: true }));
  if (ui.editDraft == null) ui.editDraft = s.criteria.map(c => ({ ...c }));
  const hist = s.criteria_history;
  return `
  <div class="row">
    <div class="card">
      <h2>Suggested criteria <span class="muted small">(criteria_1, from the model)</span></h2>
      <p class="hint">The model reads the prompt, the pairs, and your grades, and proposes criteria. Edit, untick, or switch the implementation, then accept.</p>
      <button class="btn primary" data-model data-action="suggest" ${s.pipeline_pairs.length ? '' : 'disabled'}>${s.criteria_suggestions.length ? 'Suggest again' : 'Suggest criteria'}</button>
      ${ui.suggestionDraft?.length ? `<div style="margin-top:12px">${critEditor(ui.suggestionDraft, 'suggestionDraft')}
        <button class="btn primary" data-action="accept-suggestions">Accept kept criteria</button>
        <button class="btn" data-action="discard-suggestions">Discard</button>
        <span class="small muted">Accepting adds them to your current criteria.</span></div>` : ''}
    </div>
    <div class="card">
      <h2>Your criteria <span class="muted small">(criteria_${hist.at(-1)?.version ?? 2})</span></h2>
      <p class="hint">Write criteria yourself or edit the accepted ones. "Code" criteria get JavaScript checks; "LLM" criteria get grader prompts.</p>
      ${critEditor(ui.editDraft, 'editDraft')}
      <button class="btn" data-action="add-crit" data-draft="editDraft">+ Add criterion</button>
      <button class="btn primary" data-action="save-crit">Save criteria</button>
      ${hist.length ? `<details style="margin-top:10px"><summary>Version history (${hist.length})</summary>
        ${hist.slice().reverse().map(h => `<div class="small" style="margin-top:6px"><b>criteria_${h.version}</b> · ${esc(h.source)} · ${new Date(h.at).toLocaleString()}<br>${h.items.map(c => `${esc(c.name)} <span class="pill ${c.implementation}">${c.implementation}</span>`).join(' ')}</div>`).join('')}
      </details>` : ''}
    </div>
  </div>`;
}

function resultDots(aid) {
  const rows = [...S.code_results, ...S.llm_results].filter(r => r.assertionId === aid);
  return `<div class="chips" style="margin-top:6px">${rows.map(r => `<span class="dot ${r.pass ? 'pass' : 'fail'}" title="${esc(r.pairId)}: ${r.pass ? 'pass' : 'fail'}${r.detail ? ' — ' + esc(r.detail) : ''}"></span>`).join('')}</div>`;
}

// Processes 4 and 5.
function viewAssertions() {
  const s = S, d = s.derived;
  const nCode = s.criteria.filter(c => c.implementation === 'code').length;
  const nLlm = s.criteria.filter(c => c.implementation === 'llm').length;
  const errors = [...s.code_results, ...s.llm_results].filter(r => r.detail?.startsWith('error')).length;
  return `
  <div class="card">
    <h2>Candidate assertions</h2>
    <p class="hint">For each criterion the model writes two candidates: JavaScript functions for "code" criteria (run on every pair) and grader prompts for "LLM" criteria (an LLM judge grades every pair). The dots show pass (green) or fail (red) per pair.</p>
    <button class="btn primary" data-model data-action="gen-code" ${nCode ? '' : 'disabled'}>Generate & run code assertions (${nCode})</button>
    <button class="btn primary" data-model data-action="gen-llm" ${nLlm ? '' : 'disabled'}>Generate & run LLM graders (${nLlm})</button>
    <span class="small muted">LLM grading makes one model call per grader and batch of pairs, so it can take a few minutes.</span>
    ${errors ? `<p class="small" style="color:var(--warn)">${errors} result(s) are errors and count as failures. Hover the dots for details.</p>` : ''}
  </div>
  ${s.criteria.map(c => {
    const cands = allCandidates().filter(a => a.criterionId === c.id);
    return `<div class="card"><h3>${esc(c.name)} <span class="pill ${c.implementation}">${c.implementation}</span></h3><div class="muted small">${esc(c.description)}</div>
      ${cands.length ? cands.map(a => `<div class="candidate">
        <div class="stats"><b>${esc(a.name)}</b><span>pass rate ${bar(d.assertion_selectivities[a.id])}</span></div>
        ${a.kind === 'code' ? `<pre>${highlightJs(a.code)}</pre>` : `<pre>${esc(a.prompt)}</pre>`}
        ${resultDots(a.id)}
      </div>`).join('') : '<p class="muted small">No candidates yet.</p>'}
    </div>`;
  }).join('')}`;
}

// Process 6.
function viewAlign() {
  const s = S, d = s.derived, p = d.sampled_pair;
  const cands = allCandidates();
  const nGraded = Object.keys(d.human_grades).length;
  const rows = [...s.code_results, ...s.llm_results];
  return `
  <div class="row">
    <div class="card">
      <h2>Grade this output <span class="muted small">(sampled_pair)</span></h2>
      <p class="hint">The app picks ungraded outputs, alternating between the one the assertions think is most likely bad and the one most likely good. Each grade updates the alignment numbers. ${nGraded}/${s.pipeline_pairs.length} graded.</p>
      ${!cands.length ? '<p class="muted">Generate assertions first.</p>' : p ? `
        <div class="muted small">Pair <span class="mono">${esc(p.id)}</span> · estimated chance it is bad: <b>${pct(d.output_confidences[p.id])}</b></div>
        ${pairBox(p)}
        <details style="margin-top:6px"><summary>What the assertions say</summary>
          <table>${cands.map(a => { const r = rows.find(r => r.assertionId === a.id && r.pairId === p.id); return `<tr><td>${esc(critName(a.criterionId))}</td><td>${esc(a.name)}</td><td>${r ? `<span class="pill ${r.pass ? 'pass' : 'fail'}">${r.pass ? 'pass' : 'fail'}</span>` : ''}</td><td class="small muted">${esc(r?.detail)}</td></tr>`; }).join('')}</table>
        </details>
        <div style="margin-top:10px"><input type="text" id="note" placeholder="Optional note"></div>
        <div style="margin-top:10px; display:flex; gap:8px">
          <button class="btn good" data-action="hgrade" data-id="${esc(p.id)}" data-grade="good">👍 Good</button>
          <button class="btn bad" data-action="hgrade" data-id="${esc(p.id)}" data-grade="bad">👎 Bad</button>
          <button class="btn" data-action="goto" data-tab="select" style="margin-left:auto">Done → Select</button>
        </div>` : '<p>All outputs are graded.</p>'}
    </div>
    <div class="card">
      <h2>Alignment with your grades <span class="muted small">(assertion_alignments)</span></h2>
      <p class="hint">Coverage: share of bad outputs the assertion fails. False failure: share of good outputs it fails. Alignment: harmonic mean of coverage and 1 − false failure rate.</p>
      <div class="scroll"><table><tr><th>criterion / candidate</th><th>pass rate</th><th>coverage</th><th>false failure</th><th>alignment</th></tr>
      ${cands.map(a => { const m = d.assertion_alignments[a.id] || {}; return `<tr><td>${esc(critName(a.criterionId))}<br><span class="small muted">${esc(a.name)}</span> <span class="pill ${a.kind}">${a.kind}</span></td><td>${bar(d.assertion_selectivities[a.id])}</td><td>${bar(m.coverage)}</td><td>${bar(m.ffr, 'ffr')}</td><td>${bar(m.alignment, 'align')}</td></tr>`; }).join('')}
      </table></div>
    </div>
  </div>`;
}

// Processes 7 and 8.
function viewSelect() {
  const s = S, d = s.derived;
  const t = ui.threshold ?? s.false_failure_threshold;
  const missing = s.criteria.filter(c => !s.selected_assertions.some(a => a.criterionId === c.id));
  return `
  <div class="card">
    <h2>Pick assertions <span class="muted small">(false_failure_threshold → selected_assertions)</span></h2>
    <p class="hint">For each criterion, the app keeps the best-aligned candidate whose false failure rate is at most the threshold.</p>
    <label>Highest false failure rate allowed: <b id="tval">${pct(t)}</b>
      <input type="range" id="threshold" min="0" max="1" step="0.05" value="${t}" style="width:260px; vertical-align:middle"></label>
    <button class="btn primary" data-action="select">Select assertions</button>
    ${s.selected_assertions.length ? `<table style="margin-top:12px"><tr><th>criterion</th><th>chosen candidate</th><th>coverage</th><th>false failure</th><th>alignment</th></tr>
      ${s.selected_assertions.map(a => `<tr><td>${esc(a.criterionName)}</td><td>${esc(a.name)} <span class="pill ${a.kind}">${a.kind}</span>
        <details><summary>show</summary><pre>${a.kind === 'code' ? highlightJs(a.code) : esc(a.prompt)}</pre></details></td>
        <td>${bar(a.coverage)}</td><td>${bar(a.ffr, 'ffr')}</td><td>${bar(a.alignment, 'align')}</td></tr>`).join('')}
    </table>` : ''}
    ${s.selected_assertions.length && missing.length ? `<p class="small" style="color:var(--warn)">No candidate met the threshold (or none was generated) for: ${missing.map(c => esc(c.name)).join(', ')}.</p>` : ''}
  </div>
  <div class="card">
    <h2>Alignment report <span class="muted small">(alignment_report)</span></h2>
    ${d.alignment_report}
  </div>`;
}

// Processes 9 and 10.
function viewRun() {
  const s = S, tbl = s.evaluation_table;
  if (ui.refineDraft == null) ui.refineDraft = s.criteria.map(c => ({ ...c }));
  return `
  <div class="card">
    <h2>Run the selected assertions <span class="muted small">(run_request)</span></h2>
    <p class="hint">${s.selected_assertions.length} selected assertion(s). Choose which outputs to run on.</p>
    ${['all', 'ungraded', 'graded'].map(k => `<button class="btn ${s.run_request === k ? 'sel' : ''}" data-model data-action="run" data-req="${k}" ${s.selected_assertions.length ? '' : 'disabled'}>Run on ${k} outputs</button>`).join(' ')}
  </div>
  ${tbl ? `<div class="card">
    <h2>Evaluation table <span class="muted small">(evaluation_table)</span></h2>
    <div class="stats"><span><span class="big">${pct(tbl.summary.passRate)}</span> of ${tbl.summary.pairs} outputs pass every assertion</span>
      <button class="btn" data-action="csv">Export CSV</button></div>
    <div class="scroll" style="margin-top:10px"><table><tr><th>pair</th><th>output</th><th>your grade</th>${tbl.columns.map(c => `<th>${esc(c.label)} <span class="pill ${c.kind}">${c.kind}</span></th>`).join('')}<th>overall</th></tr>
      ${tbl.rows.map(r => `<tr><td class="mono">${esc(r.pairId)}</td><td class="clip"><div>${esc(r.output)}</div></td><td>${r.human_grade ? `<span class="pill ${r.human_grade}">${r.human_grade}</span>` : ''}</td>
        ${r.cells.map(c => `<td>${c ? `<span class="pill ${c.pass ? 'pass' : 'fail'}" title="${esc(c.detail)}">${c.pass ? 'pass' : 'fail'}</span>` : ''}</td>`).join('')}
        <td><span class="pill ${r.overall}">${r.overall}</span></td></tr>`).join('')}
    </table></div>
  </div>` : ''}
  <div class="card">
    <h2>Refine criteria</h2>
    <p class="hint">Having seen the results, change your criteria. Saving creates a new criteria version; then generate assertions again on the Assertions tab.</p>
    ${critEditor(ui.refineDraft, 'refineDraft')}
    <button class="btn" data-action="add-crit" data-draft="refineDraft">+ Add criterion</button>
    <button class="btn primary" data-action="refine">Save refined criteria</button>
  </div>`;
}

const VIEWS = { data: viewData, grade: viewGrade, criteria: viewCriteria, assertions: viewAssertions, align: viewAlign, select: viewSelect, run: viewRun };

function render() {
  if (!S) return;
  $('#tabs').innerHTML = TABS.map(([k, label, done], i) => `<button class="${k === tab ? 'active' : ''} ${done(S) ? 'done' : ''}" data-action="goto" data-tab="${k}"><span class="step">${done(S) ? '✓' : i + 1}</span>${label}</button>`).join('');
  $('#view').innerHTML = VIEWS[tab]();
  setBusy(ui.busy);
}

// ---------- events ----------
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.draft) ui[t.dataset.draft][+t.dataset.i][t.dataset.field] = t.value;
  if (t.id === 'threshold') { ui.threshold = Number(t.value); $('#tval').textContent = pct(ui.threshold); }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.action === 'include') { ui.suggestionDraft[+t.dataset.i].include = t.checked; render(); }
  if (t.id === 'file' && t.files[0]) {
    const text = await t.files[0].text();
    try {
      let body;
      if (t.files[0].name.endsWith('.csv')) body = { prompt: S.prompt, pairs: parseCsv(text) };
      else { const j = JSON.parse(text); body = Array.isArray(j) ? { prompt: S.prompt, pairs: j } : { prompt: j.prompt ?? S.prompt, pairs: j.pairs }; }
      resetDrafts();
      await api('/api/import', body);
    } catch (err) { showError(err.message); }
  }
});

function resetDrafts() { ui.suggestionDraft = null; ui.refineDraft = null; ui.editDraft = null; ui.threshold = null; }
const cleanCrit = list => list.map(({ include, ...c }) => c);

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled || el.type === 'checkbox') return;
  const a = el.dataset.action, d = el.dataset;
  const note = () => $('#note')?.value || '';
  switch (a) {
    case 'goto': tab = d.tab; ui.editDraft = null; ui.refineDraft = null; render(); break;
    case 'save-prompt': await api('/api/prompt', { prompt: $('#prompt').value }); break;
    case 'load-sample': resetDrafts(); await api('/api/sample', {}); break;
    case 'reset': if (confirm('Delete all data, grades, criteria, and assertions?')) { resetDrafts(); await api('/api/reset', {}); } break;
    case 'pgrade': await api('/api/preliminary-grade', { pairId: d.id, grade: d.grade || null, note: note() }); break;
    case 'suggest':
      if (await api('/api/criteria/suggest', {}, 'Model is suggesting criteria…')) ui.suggestionDraft = S.criteria_suggestions.map(c => ({ ...c, include: true }));
      render(); break;
    case 'impl': ui[d.draft][+d.i].implementation = d.impl; render(); break;
    case 'remove': ui[d.draft].splice(+d.i, 1); render(); break;
    case 'add-crit': ui[d.draft].push({ name: '', description: '', implementation: 'llm' }); render(); break;
    case 'accept-suggestions': {
      const kept = cleanCrit(ui.suggestionDraft.filter(c => c.include !== false));
      if (await api('/api/criteria', { items: [...S.criteria, ...kept], source: 'process1-modify' })) { ui.suggestionDraft = null; ui.editDraft = null; render(); }
      break;
    }
    case 'discard-suggestions': ui.suggestionDraft = []; render(); break;
    case 'save-crit': if (await api('/api/criteria', { items: cleanCrit(ui.editDraft), source: 'process3-specify' })) { ui.editDraft = null; ui.refineDraft = null; render(); } break;
    case 'gen-code': await api('/api/assertions/code', {}, 'Model is writing code assertions, then running them…'); break;
    case 'gen-llm': await api('/api/assertions/llm', {}, 'Model is writing grader prompts, then an LLM judge grades every output…'); break;
    case 'hgrade': await api('/api/human-grade', { pairId: d.id, grade: d.grade, note: note() }); break;
    case 'select': await api('/api/select', { false_failure_threshold: ui.threshold ?? S.false_failure_threshold }); ui.threshold = null; render(); break;
    case 'run': await api('/api/run', { run_request: d.req }, `Running selected assertions on ${d.req} outputs…`); break;
    case 'refine': if (await api('/api/criteria', { items: cleanCrit(ui.refineDraft), source: 'process10-refine' })) { ui.refineDraft = null; ui.editDraft = null; render(); } break;
    case 'csv': {
      const t = S.evaluation_table;
      const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [['pair', 'input', 'output', 'human_grade', ...t.columns.map(c => c.label), 'overall'].map(q).join(',')];
      for (const r of t.rows) lines.push([r.pairId, r.input, r.output, r.human_grade, ...r.cells.map(c => (c ? (c.pass ? 'pass' : 'fail') : '')), r.overall].map(q).join(','));
      download('evaluation_table.csv', lines.join('\n'), 'text/csv');
      break;
    }
  }
});

api('/api/state');
