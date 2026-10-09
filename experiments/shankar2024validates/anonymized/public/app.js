// System X frontend. Each section is labelled with the design step it implements.
const $view = document.getElementById('view');
const ui = {
  tab: location.hash.slice(1) || 'data',
  state: null,
  busy: {}, // operation -> true while a request runs
  gradingTarget: null, // r5
  gradingSkip: [],
  drafts: null, // editable copy of r4 (becomes r4_2 / r4_3 on save)
  draftsDirty: false,
  threshold: null, // r17
  scope: 'all', // r22
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`);
const fmtInput = (i) => (typeof i === 'string' ? i : Object.entries(i || {}).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n'));

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function toast(msg, err) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = err ? 'err' : ''; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, err ? 8000 : 3000);
}

async function run(op, fn) {
  if (ui.busy[op]) return;
  ui.busy[op] = true; render();
  try {
    const data = await fn();
    if (data && data.outputs) setState(data);
    if (data?.errors?.length) toast(`Some items failed:\n${data.errors.join('\n')}`, true);
  } catch (e) { toast(e.message, true); }
  ui.busy[op] = false; render();
}

function setState(s) {
  ui.state = s;
  if (!ui.draftsDirty) ui.drafts = structuredClone(s.criteria);
  if (ui.threshold === null) ui.threshold = s.threshold;
  ui.scope = s.runScope || ui.scope;
}

const spin = (op) => (ui.busy[op] ? ' <span class="spinner"></span>' : '');
const outById = (id) => ui.state.outputs.find((o) => o.id === id);
const gradeOf = (id) => ui.state.grades.find((g) => g.outputId === id);
const critById = (id) => ui.state.criteria.find((c) => c.id === id);

// ---------------------------------------------------------------- render
function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  const s = ui.state;
  if (!s) { $view.innerHTML = '<div class="empty">Loading…</div>'; return; }
  document.getElementById('status').textContent = s.outputs.length
    ? `${s.outputs.length} outputs · ${s.grades.length} graded · ${s.criteria.length} criteria (v${s.criteriaVersion}) · ${s.candidates.length} candidates`
    : 'No data loaded';
  const focus = document.activeElement?.dataset?.key;
  $view.innerHTML = ({ data: renderData, criteria: renderCriteria, impl: renderImpl, report: renderReport, run: renderRun }[ui.tab] || renderData)();
  if (focus) $view.querySelector(`[data-key="${focus}"]`)?.focus();
}

function outputCard(o, extra = '') {
  const g = gradeOf(o.id);
  return `<div class="output"><div class="row"><b>${esc(o.id)}</b>${g ? `<span class="pill ${g.grade}">${g.grade}</span>` : '<span class="pill">ungraded</span>'}<span class="spacer"></span>${extra}</div>
    <div class="in">${esc(fmtInput(o.input))}</div><div class="out">${esc(o.output)}</div>${g?.note ? `<div class="muted">Note: ${esc(g.note)}</div>` : ''}</div>`;
}

// Tab 1 — process start (r1, r2) and P2 (tool_1 select -> r5, human evaluate -> r3 loop)
function renderData() {
  const s = ui.state;
  const load = `<div class="card"><h2>Prompt and outputs</h2>
    <p class="muted">Paste the prompt (r1) and the LLM outputs to evaluate (r2) as JSON (<code>[{"id","input","output"}]</code>) or CSV with <code>id,input,output</code> columns. Loading replaces the current session.</p>
    <label class="muted">Prompt</label><textarea id="in-prompt" data-key="in-prompt">${esc(s.prompt)}</textarea>
    <label class="muted">Outputs (JSON or CSV)</label><textarea id="in-outputs" data-key="in-outputs" class="code" placeholder='[{"id":"o1","input":"…","output":"…"}]'></textarea>
    <div class="row" style="margin-top:8px"><input type="file" id="in-file" accept=".json,.csv,.txt"><span class="spacer"></span>
      <button class="btn" data-action="load-sample">Load sample data${spin('load')}</button>
      <button class="btn primary" data-action="load-data">Load</button></div></div>`;
  if (!s.outputs.length) return load;

  const t = ui.gradingTarget && !gradeOf(ui.gradingTarget.id) ? ui.gradingTarget : null;
  const grading = `<div class="card"><h2>Grade outputs</h2>
    <p class="muted">The next ungraded output is picked for you. Grade it good or bad; an optional note explains why. Grades are used to suggest criteria and to check how well each evaluator agrees with you.</p>
    ${t ? `${outputCard(t)}<input type="text" id="grade-note" data-key="grade-note" placeholder="Optional note: why is it good or bad?">
      <div class="row end" style="margin-top:8px"><button class="btn" data-action="skip">Skip</button>
      <button class="btn bad" data-action="grade" data-id="${esc(t.id)}" data-grade="bad">👎 Bad</button>
      <button class="btn good" data-action="grade" data-id="${esc(t.id)}" data-grade="good">👍 Good</button></div>`
      : `<div class="empty">${s.grades.length === s.outputs.length ? 'All outputs are graded.' : 'No output selected.'} <button class="btn" data-action="next-grade">Pick next output</button></div>`}
    <p class="muted">${s.grades.length} of ${s.outputs.length} graded (${s.grades.filter((g) => g.grade === 'bad').length} bad).</p></div>`;

  const list = `<div class="card"><h2>All outputs</h2><div class="list">${s.outputs.map((o) => outputCard(o, `
      <button class="btn good" data-action="grade" data-id="${esc(o.id)}" data-grade="good" title="Good">👍</button>
      <button class="btn bad" data-action="grade" data-id="${esc(o.id)}" data-grade="bad" title="Bad">👎</button>
      ${gradeOf(o.id) ? `<button class="btn" data-action="ungrade" data-id="${esc(o.id)}" title="Remove grade">✕</button>` : ''}`)).join('')}</div></div>`;

  return `<div class="grid"><div>${grading}<div class="card"><h2>Prompt</h2><div style="white-space:pre-wrap">${esc(s.prompt)}</div></div><details class="card"><summary>Load different data</summary>${load}</details></div><div>${list}</div></div>`;
}

// Tab 2 — P1 (model_1 generate -> r4_1, human modify -> r4_2) and P3 (human specify -> r4_2)
function criteriaEditor(saveLabel) {
  const d = ui.drafts || [];
  return `${d.length ? d.map((c, i) => `<div class="crit">
      <div class="row"><input type="text" data-key="cn-${i}" data-field="name" data-i="${i}" value="${esc(c.name)}" placeholder="Criterion name">
        <select data-field="implementation" data-i="${i}" style="width:auto"><option value="code"${c.implementation === 'code' ? ' selected' : ''}>code assertion</option><option value="llm"${c.implementation === 'llm' ? ' selected' : ''}>LLM judge</option></select>
        <span class="pill">${c.source === 'model' ? 'suggested' : 'yours'}</span>
        <button class="btn" data-action="del-crit" data-i="${i}" title="Delete">✕</button></div>
      <textarea data-key="cd-${i}" data-field="description" data-i="${i}" style="min-height:44px;margin-top:6px" placeholder="What must an output satisfy to pass?">${esc(c.description)}</textarea></div>`).join('')
    : '<div class="empty">No criteria yet. Ask for suggestions or add your own.</div>'}
    <div class="row" style="margin-top:8px"><button class="btn" data-action="add-crit">+ Add criterion</button><span class="spacer"></span>
      ${ui.draftsDirty ? '<span class="pill warn">unsaved changes</span><button class="btn" data-action="discard-drafts">Discard</button>' : ''}
      <button class="btn primary" data-action="save-crit" data-label="${esc(saveLabel)}"${ui.draftsDirty ? '' : ' disabled'}>Save criteria</button></div>`;
}

function renderCriteria() {
  const s = ui.state;
  if (!s.outputs.length) return '<div class="empty">Load a prompt and outputs first (tab 1).</div>';
  const sugg = s.criteriaSuggestions || [];
  const suggest = `<div class="card"><h2>Suggested criteria</h2>
    <p class="muted">A model reads the prompt, the outputs and your grades and proposes criteria. Review each suggestion before adding it.</p>
    <div class="row"><button class="btn primary" data-action="gen-crit"${ui.busy.genCrit ? ' disabled' : ''}>${sugg.length ? 'Suggest again' : 'Suggest criteria'}${spin('genCrit')}</button>
      ${sugg.length ? '<button class="btn" data-action="accept-all">Add all</button><button class="btn" data-action="clear-sugg">Dismiss all</button>' : ''}</div>
    ${ui.busy.genCrit ? '<p class="muted">Generating… this can take up to a minute.</p>' : ''}
    ${sugg.map((c, i) => `<div class="crit"><div class="row"><b>${esc(c.name)}</b><span class="pill ${c.implementation}">${c.implementation === 'code' ? 'code' : 'LLM judge'}</span><span class="spacer"></span>
      <button class="btn" data-action="accept-sugg" data-i="${i}">Add</button><button class="btn" data-action="drop-sugg" data-i="${i}">Dismiss</button></div><div>${esc(c.description)}</div></div>`).join('')}</div>`;
  const history = s.criteriaHistory.length ? `<details class="card"><summary>Earlier versions (${s.criteriaHistory.length})</summary>
    ${s.criteriaHistory.slice().reverse().map((h) => `<div class="crit"><div class="row"><b>v${h.version}</b><span class="muted">${esc(h.label)} · ${new Date(h.at).toLocaleString()}</span><span class="spacer"></span><button class="btn" data-action="revert" data-v="${h.version}">Revert to this</button></div>
      <div class="muted">${h.criteria.map((c) => esc(c.name)).join(' · ') || '(empty)'}</div></div>`).join('')}</details>` : '';
  return `<div class="grid"><div>${suggest}</div><div><div class="card"><h2>Your criteria <span class="muted">v${s.criteriaVersion}</span></h2>
    <p class="muted">Edit, delete or add criteria. Choose whether each one is checked by code or by an LLM judge.</p>${criteriaEditor('edited')}</div>${history}</div></div>`;
}

// Tab 3 — P4, P5 (candidates + execution) and P6 (alignment, r16, human evaluate loop)
function verdictStrip(cid) {
  const s = ui.state;
  return `<div class="strip">${s.outputs.map((o) => {
    const r = s.results[cid]?.[o.id];
    const g = gradeOf(o.id);
    const cls = r?.pass === true ? 'p' : r?.pass === false ? 'f' : 'n';
    const title = `${o.id}: ${r?.pass === true ? 'pass' : r?.pass === false ? 'fail' : `error ${r?.error || ''}`}${g ? ` · you: ${g.grade}` : ''}${r?.reason ? ` — ${r.reason}` : ''}`;
    return `<span class="${cls} ${g ? (g.grade === 'good' ? 'g' : 'b') : ''}" title="${esc(title)}">${r?.pass === false ? '✕' : ''}</span>`;
  }).join('')}</div>`;
}

const bar = (x, color) => `<span class="bar"><i style="width:${x === null || x === undefined ? 0 : Math.round(x * 100)}%;background:${color}"></i></span>`;

function renderImpl() {
  const s = ui.state;
  if (!s.criteria.length) return '<div class="empty">Save some criteria first (tab 2).</div>';
  const ev = s.evaluation;
  const nCode = s.criteria.filter((c) => c.implementation === 'code').length;
  const nLlm = s.criteria.length - nCode;
  const selectedIds = new Set(s.selected.map((x) => x.candidateId));
  const crits = s.criteria.map((c) => {
    const cands = s.candidates.filter((k) => k.criterionId === c.id);
    const op = c.implementation === 'code' ? 'genCode' : 'genLlm';
    return `<div class="card"><div class="row"><h2 style="margin:0">${esc(c.name)}</h2><span class="pill ${c.implementation}">${c.implementation === 'code' ? 'code' : 'LLM judge'}</span><span class="spacer"></span>
      <button class="btn" data-action="${op}" data-id="${esc(c.id)}"${ui.busy[op] || ui.busy[`${op}:${c.id}`] ? ' disabled' : ''}>${cands.length ? 'Regenerate' : 'Generate'} candidates${spin(`${op}:${c.id}`)}</button></div>
      <div class="muted">${esc(c.description)}</div>
      ${cands.length ? cands.map((k) => `<div class="cand ${selectedIds.has(k.id) ? 'selected' : ''}"><div class="row"><b>${esc(k.id)}</b>${k.stale ? '<span class="pill warn">criterion changed — regenerate</span>' : ''}${selectedIds.has(k.id) ? '<span class="pill good">selected</span>' : ''}<span class="spacer"></span>
          <span class="muted">coverage</span> ${bar(ev.coverage[k.id], '#2f6fde')} ${pct(ev.coverage[k.id])}
          <span class="muted">false fail</span> ${bar(ev.ffr[k.id], '#d9534f')} ${pct(ev.ffr[k.id])}
          <span class="muted">alignment</span> <b>${pct(ev.alignment[k.id])}</b></div>
        <pre>${esc(k.kind === 'code' ? k.code : k.prompt)}</pre>${k.rationale ? `<div class="muted">${esc(k.rationale)}</div>` : ''}${verdictStrip(k.id)}</div>`).join('')
    : '<div class="empty" style="margin-top:8px">No candidates yet.</div>'}</div>`;
  }).join('');

  const sug = s.suggestedOutputId && outById(s.suggestedOutputId);
  const graders = `<div class="card" style="position:sticky;top:70px"><h2>Grade to sharpen the metrics</h2>
    <p class="muted">Coverage = share of your <b>bad</b> outputs a candidate fails. False-failure rate = share of your <b>good</b> outputs it fails. Alignment combines both. The output below is the ungraded one the candidates disagree on most.</p>
    ${sug ? `${outputCard(sug)}<input type="text" id="grade-note" data-key="grade-note2" placeholder="Optional note">
      <div class="row end" style="margin-top:8px"><button class="btn bad" data-action="grade" data-id="${esc(sug.id)}" data-grade="bad">👎 Bad</button><button class="btn good" data-action="grade" data-id="${esc(sug.id)}" data-grade="good">👍 Good</button></div>`
    : '<div class="empty">Every output is graded.</div>'}
    <p class="muted">${s.grades.length}/${s.outputs.length} graded. Legend: green = pass, red ✕ = fail, grey = error; outline green/dark = you graded good/bad.</p></div>`;

  return `<div class="card"><div class="row"><h2 style="margin:0">Candidate implementations</h2><span class="spacer"></span>
    <button class="btn" data-action="genCode"${!nCode || ui.busy.genCode ? ' disabled' : ''}>Generate all code assertions (${nCode})${spin('genCode')}</button>
    <button class="btn" data-action="genLlm"${!nLlm || ui.busy.genLlm ? ' disabled' : ''}>Generate & run all LLM judges (${nLlm})${spin('genLlm')}</button></div>
    <p class="muted">For each criterion a model writes several candidate implementations. Code assertions run in a sandbox; judge prompts are run by a separate judge model on every output.${ui.busy.genLlm ? ' Running judges can take a few minutes.' : ''}</p></div>
    <div class="grid" style="grid-template-columns:2fr 1fr"><div>${crits}</div><div>${graders}</div></div>`;
}

// Tab 4 — P7 (human specify r17 -> tool_1 select r18) and P8 (r19, r20, r21)
function renderReport() {
  const s = ui.state;
  if (!s.candidates.length) return '<div class="empty">Generate candidate implementations first (tab 3).</div>';
  const stale = s.selected.length && s.gradesAtSelection !== s.grades.length;
  const sel = `<div class="card"><h2>Choose evaluators</h2>
    <p class="muted">Set the highest false-failure rate you accept. For each criterion the best-aligned candidate under this threshold is selected.</p>
    <div class="row"><label>Max false-failure rate <b id="thr-val">${pct(ui.threshold)}</b></label>
      <input type="range" min="0" max="1" step="0.05" value="${ui.threshold}" data-action-input="threshold" style="width:240px">
      <button class="btn primary" data-action="select">Select evaluators${spin('select')}</button>
      ${stale ? '<span class="pill warn">grades changed since last selection</span>' : ''}</div>
    ${s.unmet?.length ? `<p class="muted">No candidate meets the threshold for: ${s.unmet.map((id) => esc(critById(id)?.name || id)).join(', ')}.</p>` : ''}</div>`;
  if (!s.report) return sel;
  const { card, tables, chart } = s.report;
  const chosen = s.selected.map((x) => {
    const k = s.candidates.find((c) => c.id === x.candidateId);
    return `<div class="cand"><div class="row"><b>${esc(critById(x.criterionId)?.name)}</b><span class="pill ${k?.kind}">${k?.kind === 'code' ? 'code' : 'LLM judge'}</span><span class="muted">${esc(k?.id)}</span></div><pre>${esc(k?.kind === 'code' ? k.code : k?.prompt)}</pre></div>`;
  }).join('');
  return `${sel}<div class="grid"><div><div class="card"><h2>Report card</h2>
      <div class="metric"><b>${pct(card.coverage)}</b><small>coverage</small></div><div class="metric"><b>${pct(card.ffr)}</b><small>false-failure rate</small></div><div class="metric"><b>${pct(card.alignment)}</b><small>alignment</small></div>
      <p class="muted">Selected set (an output fails if any evaluator fails it), measured on ${card.nGraded} graded outputs (${card.nBad} bad, ${card.nGood} good).</p>
      ${chart}</div>
    <div class="card"><h2>Per criterion</h2><table><tr><th>Criterion</th><th title="you: bad, evaluator: fail">caught</th><th title="you: bad, evaluator: pass">missed</th><th title="you: good, evaluator: fail">false fail</th><th title="you: good, evaluator: pass">correct pass</th></tr>
      ${tables.map((t) => `<tr><td>${esc(t.name)}</td><td>${t.tp}</td><td>${t.fn}</td><td>${t.fp}</td><td>${t.tn}</td></tr>`).join('')}</table></div></div>
    <div class="card"><div class="row"><h2 style="margin:0">Selected evaluators</h2><span class="spacer"></span><a class="btn" href="/api/selected.json">Download JSON</a></div>${chosen}</div></div>`;
}

// Tab 5 — P9 (human specify r22 -> tool_3 execute r23 -> tool_3 compose r24) and P10 (human modify -> r4_3)
function renderRun() {
  const s = ui.state;
  if (!s.selected.length) return '<div class="empty">Select evaluators first (tab 4).</div>';
  const t = s.resultsTable;
  const table = t ? `<div class="list"><table><tr><th>id</th><th>output</th><th>you</th>${t.columns.map((c) => `<th>${esc(c.name)}</th>`).join('')}<th>overall</th></tr>
    ${t.rows.map((r) => `<tr><td>${esc(r.outputId)}</td><td>${esc(r.output)}</td><td>${r.humanGrade ? `<span class="pill ${r.humanGrade}">${r.humanGrade}</span>` : ''}</td>
      ${r.cells.map((c) => `<td class="${c === true ? 'pass' : c === false ? 'fail' : ''}">${c === true ? 'pass' : c === false ? 'fail' : '—'}</td>`).join('')}
      <td class="${r.verdict === true ? 'pass' : r.verdict === false ? 'fail' : ''}">${r.verdict === true ? 'pass' : r.verdict === false ? 'fail' : '—'}</td></tr>`).join('')}</table></div>
    <p class="muted">${t.rows.length} rows · scope: ${esc(t.scope)}</p>` : '<div class="empty">Not run yet.</div>';
  return `<div class="grid" style="grid-template-columns:3fr 2fr"><div class="card"><h2>Run selected evaluators on all outputs</h2>
    <div class="row"><span class="muted">Show</span><span class="seg">${['all', 'failing', 'passing'].map((v) => `<button data-action="scope" data-v="${v}" class="${ui.scope === v ? 'on' : ''}">${v}</button>`).join('')}</span>
      <button class="btn primary" data-action="run">Run${spin('run')}</button><span class="spacer"></span>${t ? '<a class="btn" href="/api/run.csv">Download CSV</a>' : ''}</div>
    <div style="margin-top:10px">${table}</div></div>
    <div class="card"><h2>Revise criteria</h2><p class="muted">Seeing the results, edit the criteria. Saving creates a new version; regenerate candidates for changed criteria in tab 3.</p>${criteriaEditor('revised after results')}</div></div>`;
}

// ---------------------------------------------------------------- actions
async function nextGrade() {
  const r = await api('GET', `/api/grading/next?skip=${encodeURIComponent(ui.gradingSkip.join(','))}`);
  ui.gradingTarget = r.output;
  render();
}

const actions = {
  'load-sample': () => run('load', async () => { const d = await api('POST', '/api/data', { sample: true }); ui.draftsDirty = false; ui.gradingSkip = []; ui.gradingTarget = null; ui.threshold = null; setTimeout(nextGrade); return d; }),
  'load-data': () => run('load', async () => {
    const d = await api('POST', '/api/data', { prompt: document.getElementById('in-prompt').value, outputsText: document.getElementById('in-outputs').value });
    ui.draftsDirty = false; ui.gradingSkip = []; ui.gradingTarget = null; ui.threshold = null; setTimeout(nextGrade); return d;
  }),
  'next-grade': () => { ui.gradingSkip = []; nextGrade(); },
  skip: () => { ui.gradingSkip.push(ui.gradingTarget.id); nextGrade(); },
  grade: (el) => run('grade', async () => {
    const note = document.getElementById('grade-note');
    const isTarget = note && (ui.gradingTarget?.id === el.dataset.id || ui.state.suggestedOutputId === el.dataset.id);
    const d = await api('POST', '/api/grades', { outputId: el.dataset.id, grade: el.dataset.grade, note: isTarget ? note.value : '' });
    if (ui.gradingTarget?.id === el.dataset.id) setTimeout(nextGrade);
    return d;
  }),
  ungrade: (el) => run('grade', () => api('DELETE', `/api/grades/${encodeURIComponent(el.dataset.id)}`)),
  'gen-crit': () => run('genCrit', () => api('POST', '/api/criteria/generate')),
  'accept-sugg': (el) => acceptSuggestions([Number(el.dataset.i)]),
  'accept-all': () => acceptSuggestions(ui.state.criteriaSuggestions.map((_, i) => i)),
  'drop-sugg': (el) => { ui.state.criteriaSuggestions.splice(Number(el.dataset.i), 1); if (!ui.state.criteriaSuggestions.length) run('sugg', () => api('POST', '/api/criteria/suggestions/clear')); else render(); },
  'clear-sugg': () => run('sugg', () => api('POST', '/api/criteria/suggestions/clear')),
  'add-crit': () => { ui.drafts.push({ name: '', description: '', implementation: 'llm', source: 'human' }); ui.draftsDirty = true; render(); },
  'del-crit': (el) => { ui.drafts.splice(Number(el.dataset.i), 1); ui.draftsDirty = true; render(); },
  'discard-drafts': () => { ui.draftsDirty = false; ui.drafts = structuredClone(ui.state.criteria); render(); },
  'save-crit': (el) => run('saveCrit', async () => {
    const remaining = ui.state.criteriaSuggestions || [];
    const d = await api('PUT', '/api/criteria', { criteria: ui.drafts.filter((c) => c.name.trim()), label: el.dataset.label, clearSuggestions: !remaining.length, remainingSuggestions: remaining.map((c) => c.id) });
    ui.draftsDirty = false; return d;
  }),
  revert: (el) => run('revert', async () => { const d = await api('POST', '/api/criteria/revert', { version: Number(el.dataset.v) }); ui.draftsDirty = false; return d; }),
  genCode: (el) => genCandidates('genCode', '/api/candidates/code', el.dataset.id),
  genLlm: (el) => genCandidates('genLlm', '/api/candidates/llm', el.dataset.id),
  select: () => run('select', () => api('POST', '/api/selection', { threshold: ui.threshold })),
  scope: (el) => { ui.scope = el.dataset.v; render(); },
  run: () => run('run', () => api('POST', '/api/run', { scope: ui.scope })),
};

function acceptSuggestions(idxs) {
  const sugg = ui.state.criteriaSuggestions;
  for (const i of idxs) ui.drafts.push({ ...sugg[i] });
  ui.state.criteriaSuggestions = sugg.filter((_, i) => !idxs.includes(i));
  ui.draftsDirty = true;
  toast('Added to your criteria — review and press "Save criteria".');
  render();
}

function genCandidates(op, url, criterionId) {
  const key = criterionId ? `${op}:${criterionId}` : op;
  return run(key, () => api('POST', url, criterionId ? { criterionIds: [criterionId] } : {}));
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('#tabs button');
  if (tab) { ui.tab = tab.dataset.tab; location.hash = ui.tab; render(); return; }
  const el = e.target.closest('[data-action]');
  if (el && actions[el.dataset.action]) { e.preventDefault(); actions[el.dataset.action](el); }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.field && el.dataset.i !== undefined) {
    ui.drafts[Number(el.dataset.i)][el.dataset.field] = el.value;
    if (!ui.draftsDirty) { ui.draftsDirty = true; if (el.tagName === 'SELECT') render(); else markDirty(); }
  }
  if (el.dataset.actionInput === 'threshold') { ui.threshold = Number(el.value); document.getElementById('thr-val').textContent = pct(ui.threshold); }
});
document.addEventListener('change', (e) => {
  if (e.target.tagName === 'SELECT' && e.target.dataset.field) render();
  if (e.target.id === 'in-file' && e.target.files[0]) e.target.files[0].text().then((t) => { document.getElementById('in-outputs').value = t; });
});
function markDirty() {
  // Re-render without losing the caret position in the field being edited.
  const el = document.activeElement; const pos = el?.selectionStart;
  render();
  const again = el?.dataset?.key && $view.querySelector(`[data-key="${el.dataset.key}"]`);
  if (again && pos !== undefined) again.setSelectionRange(pos, pos);
}

window.addEventListener('hashchange', () => { ui.tab = location.hash.slice(1) || 'data'; render(); });

(async () => {
  try { setState(await api('GET', '/api/state')); } catch (e) { toast(e.message, true); }
  render();
  if (ui.state?.outputs.length) nextGrade();
})();
