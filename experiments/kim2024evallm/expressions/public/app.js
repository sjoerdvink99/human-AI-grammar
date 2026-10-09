// System X frontend. Identifiers mirror the design (task, criteria, prompt_templates, outputs, evaluations, ...).
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const COLORS = ['#3b5bdb', '#f08c00', '#0ca678', '#d6336c', '#7048e8', '#1098ad', '#5c940d'];
const TIE = '#adb5bd';
const CLUSTER_COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#c2255c', '#6741d9', '#0c8599', '#f59f00', '#495057', '#a61e4d', '#364fc7'];

let S = null; // server state
const UI = {
  tab: 'data', jobs: {}, runId: null, selected: null, suggestions: [], selectedSuggestions: new Set(),
  dictSel: new Set(), dictEdits: [], experimentId: null, filtered: null, filterLabel: '', uploadId: null,
  history: [], historySel: null, clusterFilter: 'all', valRunId: null,
};

const TABS = [
  ['data', 'Data', 'P2–4'], ['criteria', 'Criteria', 'P5–7'], ['run', 'Run & compare', 'P1, P8'],
  ['validate', 'Validate evaluator', 'P9'], ['experiment', 'Experiment', 'P10–13'], ['upload', 'Evaluate uploads', 'P15'], ['history', 'History', 'P14'],
];

// ---------- API ----------
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
async function refresh() { S = await api('GET', '/api/state'); render(); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = 'none'), 4000); }

/** Start a background job (a generative `~` step) and poll it, showing progress. */
async function runJob(key, url, body, onDone) {
  try {
    const { jobId } = await api('POST', url, body);
    UI.jobs[key] = { status: 'running', stage: 'starting', done: 0, total: 0 };
    render();
    const poll = async () => {
      const j = await api('GET', `/api/jobs/${jobId}`);
      UI.jobs[key] = j;
      if (j.status === 'running') { updateJobViews(); setTimeout(poll, 1000); return; }
      if (j.status === 'done') { delete UI.jobs[key]; await onDone?.(j.result); await refresh(); }
      else render();
    };
    setTimeout(poll, 800);
  } catch (e) { toast(e.message); }
}
function jobView(key) {
  const j = UI.jobs[key];
  if (!j) return '';
  if (j.status === 'error') return `<div class="job error">Failed: ${esc(j.error)} <button class="link" data-action="dismiss-job" data-key="${key}">dismiss</button></div>`;
  const w = j.total ? (100 * j.done) / j.total : 5;
  return `<div class="job" data-job="${key}">⏳ ${esc(j.stage)} ${j.total ? `(${j.done}/${j.total})` : ''}<div class="progress"><div style="width:${w}%"></div></div></div>`;
}
function updateJobViews() { document.querySelectorAll('[data-job]').forEach((el) => { el.outerHTML = jobView(el.dataset.job); }); }
const busy = (key) => UI.jobs[key]?.status === 'running';

// ---------- helpers ----------
const tName = (templates, id) => (id === 'tie' ? 'Tie' : templates.find((t) => t.id === id)?.name || id);
const tColor = (templates, id) => (id === 'tie' ? TIE : COLORS[Math.max(0, templates.findIndex((t) => t.id === id)) % COLORS.length]);
const cName = (criteria, id) => criteria.find((c) => c.id === id)?.name || id;
function scoreColor(v, scale) { const r = (v - 1) / Math.max(1, scale - 1); return `hsl(${Math.round(r * 130)}, 60%, 42%)`; }
function highlight(text, frags) {
  let h = esc(text);
  for (const f of [...new Set(frags || [])].sort((a, b) => b.length - a.length)) { const ef = esc(f); if (ef) h = h.split(ef).join(`\u0000${ef}\u0001`); }
  return h.replace(/\u0000/g, '<mark>').replace(/\u0001/g, '</mark>');
}
function legend(templates, withTie = true) {
  return `<div class="legend">${templates.map((t) => `<span><span class="swatch" style="background:${tColor(templates, t.id)}"></span>${esc(t.name)}</span>`).join('')}${withTie ? `<span><span class="swatch" style="background:${TIE}"></span>Tie</span>` : ''}</div>`;
}

/** performance_overview / experiment_overview: per criterion stacked win bars (segments clickable for filters). */
function winBars({ criteria, templates, comparisons, performance, action, ctx = '' }) {
  return legend(templates) + criteria.map((c) => {
    const cs = comparisons.filter((x) => x.criterionId === c.id);
    const n = cs.length || 1;
    const segs = [...templates.map((t) => t.id), 'tie'].map((w) => {
      const k = cs.filter((x) => x.winner === w).length;
      if (!k) return '';
      return `<div style="width:${(100 * k) / n}%;background:${tColor(templates, w)}" title="${esc(tName(templates, w))}: ${k} of ${cs.length}" ${action ? `data-action="${action}" data-criterion="${c.id}" data-winner="${w}" data-ctx="${ctx}"` : ''}>${k}</div>`;
    }).join('');
    const avgs = performance.filter((p) => p.criterionId === c.id).map((p) => `<span style="color:${tColor(templates, p.templateId)}">${p.avg == null ? '–' : p.avg.toFixed(2)}</span>`).join(' / ');
    return `<div class="bar-row"><div><b>${esc(c.name)}</b></div><div class="bar">${segs}</div><div class="small muted">avg ${avgs}</div></div>`;
  }).join('');
}
function ratioBars(rows, criteria, valueKey, label, action, ctx = '') {
  return rows.map((r) => {
    const v = r[valueKey];
    const extra = r.kappa != null ? ` · κ ${r.kappa.toFixed(2)}` : '';
    const total = r.total ?? 0; const good = r.agree ?? r.consistent ?? r.correct ?? 0;
    const segs = action ? `<div style="width:${v == null ? 0 : v * 100}%;background:#2b8a3e" data-action="${action}" data-criterion="${r.criterionId}" data-agree="true" data-ctx="${ctx}" title="agree">${good}</div><div style="width:${v == null ? 0 : (1 - v) * 100}%;background:#e03131" data-action="${action}" data-criterion="${r.criterionId}" data-agree="false" data-ctx="${ctx}" title="disagree">${total - good}</div>`
      : `<div style="width:${v == null ? 0 : v * 100}%;background:#2b8a3e">${good}</div>`;
    return `<div class="bar-row"><div><b>${esc(cName(criteria, r.criterionId))}</b></div><div class="bar">${segs}</div><div class="small">${label} ${pct(v)} <span class="muted">(${good}/${total})${extra}</span></div></div>`;
  }).join('');
}

// ---------- sidebar: task_1 + criteria_1 always visible ----------
function renderSidebar() {
  const nSampled = S.sampledIds.length;
  return `<h4>Task</h4>
  <textarea id="task" rows="6" placeholder="Describe what the AI application should do…">${esc(S.task)}</textarea>
  <h4>Criteria (${S.criteria.length})</h4>
  ${S.criteria.map((c) => `<div class="sidebar-crit"><b>${esc(c.name)}</b><div class="small muted">${esc(c.description)}</div></div>`).join('') || '<div class="small muted">No criteria yet — see Criteria tab.</div>'}
  <h4>Prompt templates (${S.templates.length})</h4>
  ${S.templates.map((t) => `<div class="small"><span class="swatch" style="background:${tColor(S.templates, t.id)}"></span>${esc(t.name)}</div>`).join('') || '<div class="small muted">None yet — see Run tab.</div>'}
  <h4>Data</h4><div class="small">${S.dataset.length} inputs · ${nSampled} sampled · ${Object.keys(S.clusters).length ? `${new Set(Object.values(S.clusters)).size} clusters` : 'not clustered'}</div>
  <h4>Models</h4><div class="small muted">generator: ${esc(S.settings.generatorModel)}<br>evaluator: ${esc(S.settings.evaluatorModel)}<br>second evaluator: ${esc(S.modelRoles.alt_evaluator)}<br>embedder: ${esc(S.modelRoles.embedder)}</div>`;
}

// ---------- Data tab: P2 (human select), P3 (embed + cluster), P4 (tool select) ----------
function pca2(vectors) {
  if (vectors.length < 2) return vectors.map(() => [0, 0]);
  const d = vectors[0].length, n = vectors.length;
  const mean = new Array(d).fill(0); vectors.forEach((v) => v.forEach((x, i) => (mean[i] += x / n)));
  const X = vectors.map((v) => v.map((x, i) => x - mean[i]));
  const comps = [];
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c * 7));
    for (let it = 0; it < 60; it++) {
      const s = new Array(d).fill(0);
      for (const x of X) { const p = x.reduce((a, xi, i) => a + xi * w[i], 0); x.forEach((xi, i) => (s[i] += p * xi)); }
      for (const pc of comps) { const dot = s.reduce((a, si, i) => a + si * pc[i], 0); pc.forEach((pi, i) => (s[i] -= dot * pi)); }
      const norm = Math.hypot(...s) || 1; w = s.map((x) => x / norm);
    }
    comps.push(w);
  }
  return X.map((x) => comps.map((w) => x.reduce((a, xi, i) => a + xi * w[i], 0)));
}
function scatter() {
  const ids = S.dataset.map((d) => d.id).filter((id) => S.embeddings[id]);
  if (!ids.length) return '';
  const pts = pca2(ids.map((id) => S.embeddings[id]));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const W = 420, H = 300, pad = 16;
  const sx = (x) => pad + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * pad), sy = (y) => pad + ((y - y0) / (y1 - y0 || 1)) * (H - 2 * pad);
  const sampled = new Set(S.sampledIds);
  return `<svg width="${W}" height="${H}" style="background:#fafbfc;border:1px solid var(--line);border-radius:8px">${ids.map((id, i) => {
    const t = esc(S.dataset.find((d) => d.id === id).text.slice(0, 140));
    return `<circle cx="${sx(pts[i][0])}" cy="${sy(pts[i][1])}" r="${sampled.has(id) ? 7 : 5}" fill="${CLUSTER_COLORS[S.clusters[id] % CLUSTER_COLORS.length]}" stroke="${sampled.has(id) ? '#000' : '#fff'}" stroke-width="${sampled.has(id) ? 2 : 1}" style="cursor:pointer" data-action="toggle-sample" data-id="${id}"><title>${t}</title></circle>`;
  }).join('')}</svg><div class="small muted">Inputs projected from their embeddings (PCA); colour = cluster; outlined = sampled. Click a point to toggle it.</div>`;
}
function renderData() {
  const hasClusters = Object.keys(S.clusters).length > 0;
  const clusterIds = [...new Set(Object.values(S.clusters))].sort((a, b) => a - b);
  const rows = S.dataset.filter((d) => UI.clusterFilter === 'all' || String(S.clusters[d.id]) === UI.clusterFilter);
  return `<h2>Dataset & sampling</h2><p class="hint">Upload the inputs your prompt will be run on, then pick a sample by hand or let the system pick a diverse sample across clusters.</p>
  <div class="panel"><h3 style="margin-top:0">Upload dataset_inputs</h3>
    <div class="row"><input type="file" id="dataset-file" accept=".csv,.txt,.json,.jsonl"/>
    <select id="dataset-format" style="width:auto"><option value="auto">auto-detect</option><option value="csv">CSV (column "input")</option><option value="jsonl">JSONL</option><option value="json">JSON array</option><option value="lines">one per line</option></select></div>
    <textarea id="dataset-text" rows="4" placeholder="…or paste inputs here (one per line, or blank-line separated, or CSV/JSONL)"></textarea>
    <div class="row" style="margin-top:6px"><button class="primary" data-action="load-dataset">Load inputs</button><span class="small muted">Replaces the current dataset (${S.dataset.length} inputs).</span></div>
  </div>
  <div class="grid2">
  <div class="panel"><h3 style="margin-top:0">Cluster inputs <span class="muted small">(embed with model_3, then k-means)</span></h3>
    <div class="row"><label class="inline">clusters k <input type="number" id="k" min="1" max="10" value="${hasClusters ? clusterIds.length : 4}"></label>
    <button data-action="cluster" ${busy('cluster') || !S.dataset.length ? 'disabled' : ''}>Embed & cluster</button></div>${jobView('cluster')}
    ${scatter()}
  </div>
  <div class="panel"><h3 style="margin-top:0">Sample inputs</h3>
    <p class="small muted">Sampled inputs are used by <b>Run & compare</b> and by the evaluator validation.</p>
    <div class="row"><label class="inline">per cluster <input type="number" id="per-cluster" min="1" value="1"></label>
    <button data-action="sample-diverse" ${!hasClusters ? 'disabled title="Cluster first"' : ''}>Sample diverse inputs</button>
    <button data-action="sample-none">Clear sample</button></div>
    <p class="small">${S.sampledIds.length} sampled: ${S.sampledIds.map((id) => `<span class="chip">${esc(id)}</span>`).join('')}</p>
  </div></div>
  <div class="panel"><div class="row"><h3 style="margin:0">Inputs</h3>${hasClusters ? `<select data-action="cluster-filter" style="width:auto"><option value="all">all clusters</option>${clusterIds.map((c) => `<option value="${c}" ${UI.clusterFilter === String(c) ? 'selected' : ''}>cluster ${c + 1}</option>`).join('')}</select>` : ''}</div>
  ${S.dataset.length ? `<table><tr><th style="width:40px">use</th><th style="width:70px">id</th>${hasClusters ? '<th style="width:80px">cluster</th>' : ''}<th>text</th></tr>
  ${rows.map((d) => `<tr><td><input type="checkbox" data-action="toggle-sample" data-id="${d.id}" ${S.sampledIds.includes(d.id) ? 'checked' : ''}></td><td class="muted small">${d.id}</td>${hasClusters ? `<td><span class="swatch" style="background:${CLUSTER_COLORS[S.clusters[d.id] % CLUSTER_COLORS.length]}"></span>${S.clusters[d.id] + 1}</td>` : ''}<td>${esc(d.text)}</td></tr>`).join('')}</table>` : '<div class="empty">No dataset yet. Upload one above or click “Load example project”.</div>'}
  </div>`;
}

// ---------- Criteria tab: P5 (specify), P6 (dictionary select + modify), P7 (review loop) ----------
let dictionary = [];
function renderCriteria() {
  const cats = [...new Set(dictionary.map((d) => d.category))];
  return `<h2>Evaluation criteria</h2><p class="hint">Define what “good” means. Write criteria yourself, start from the dictionary, or ask the AI to review them.</p>
  <div class="grid2">
  <div class="panel"><h3 style="margin-top:0">Your criteria</h3>
    ${S.criteria.map((c) => `<div class="card" style="margin-bottom:8px"><div class="row"><input type="text" data-crit="${c.id}" data-field="name" value="${esc(c.name)}" style="flex:1;font-weight:600"><button class="small" data-action="del-crit" data-id="${c.id}">Remove</button></div>
      <textarea data-crit="${c.id}" data-field="description" rows="2" style="margin-top:6px">${esc(c.description)}</textarea></div>`).join('')}
    <div class="card" style="background:#f8f9fa"><b>New criterion</b><input type="text" id="new-crit-name" placeholder="Name, e.g. Empathy" style="margin:6px 0"><textarea id="new-crit-desc" rows="2" placeholder="Description: what should the evaluator look for?"></textarea>
    <button class="primary" data-action="add-crit" style="margin-top:6px">Add criterion</button></div>
  </div>
  <div>
  <div class="panel"><h3 style="margin-top:0">Review criteria with AI <span class="small muted">(model_2)</span></h3>
    <p class="small muted">Checks for ambiguous criteria (refine), overlapping ones (merge), and criteria that bundle several aspects (split). Pick suggestions, edit them, then apply.</p>
    <button data-action="review-criteria" ${busy('review') || !S.criteria.length ? 'disabled' : ''}>${UI.suggestions.length ? 'Review again' : 'Review criteria'}</button>${jobView('review')}
    ${UI.suggestions.length ? `<div style="margin-top:10px">${UI.suggestions.map((sg) => `<div class="card suggestion ${UI.selectedSuggestions.has(sg.id) ? 'selected' : ''}" style="margin-bottom:8px">
      <label class="inline"><input type="checkbox" data-action="toggle-suggestion" data-id="${sg.id}" ${UI.selectedSuggestions.has(sg.id) ? 'checked' : ''}><span class="type">${sg.type}</span></label>
      <span class="small"> ${sg.criterion_ids.map((i) => `<span class="chip">${esc(cName(S.criteria, i))}</span>`).join(' ')} →</span>
      <div class="small muted" style="margin:4px 0">${esc(sg.reason)}</div>
      ${sg.criteria.map((nc, k) => `<input type="text" data-sug="${sg.id}" data-k="${k}" data-field="name" value="${esc(nc.name)}" style="font-weight:600;margin-top:4px"><textarea data-sug="${sg.id}" data-k="${k}" data-field="description" rows="2">${esc(nc.description)}</textarea>`).join('')}
    </div>`).join('')}
    <div class="row"><button class="primary" data-action="apply-suggestions" ${UI.selectedSuggestions.size ? '' : 'disabled'}>Apply ${UI.selectedSuggestions.size} selected</button><button data-action="dismiss-suggestions">Discard</button></div></div>` : ''}
  </div>
  <div class="panel"><h3 style="margin-top:0">Criteria dictionary</h3>
    ${cats.map((cat) => `<h4>${esc(cat)}</h4>${dictionary.map((d, i) => d.category !== cat ? '' : `<span class="chip ${UI.dictSel.has(i) ? 'sel' : ''}" data-action="dict-toggle" data-i="${i}" title="${esc(d.description)}">${UI.dictSel.has(i) ? '✓ ' : ''}${esc(d.name)}</span>`).join('')}`).join('')}
    ${UI.dictSel.size ? `<h4>Selected — edit before adding</h4>${[...UI.dictSel].map((i) => { const e = UI.dictEdits[i] || dictionary[i]; return `<div class="card" style="margin-bottom:6px"><input type="text" data-dict="${i}" data-field="name" value="${esc(e.name)}" style="font-weight:600"><textarea data-dict="${i}" data-field="description" rows="2">${esc(e.description)}</textarea></div>`; }).join('')}
      <button class="primary" data-action="dict-add">Add ${UI.dictSel.size} to criteria</button>` : ''}
  </div></div></div>`;
}

// ---------- Run tab: P1 (specify templates → generate → evaluate → compare → modify loop) + P8 details ----------
function currentRun() { return S.runs.find((r) => r.id === UI.runId) || S.runs[S.runs.length - 1]; }
function renderRun() {
  const run = currentRun();
  const sampled = S.dataset.filter((d) => S.sampledIds.includes(d.id));
  return `<h2>Run & compare prompt templates</h2><p class="hint">Write prompt templates (use <code>{{input}}</code> for the input and <code>{{task}}</code> for the task), run them on the sampled inputs, and compare how the evaluator scores the outputs on your criteria.</p>
  <div class="panel"><div class="row" style="justify-content:space-between"><h3 style="margin:0">prompt_templates</h3><button class="small" data-action="add-template">+ Add template</button></div>
  <div class="grid-auto" style="margin-top:10px">${S.templates.map((t) => `<div class="card" style="border-top:4px solid ${tColor(S.templates, t.id)}"><div class="row"><input type="text" data-tpl="${t.id}" data-field="name" value="${esc(t.name)}" style="flex:1;font-weight:600"><button class="small" data-action="del-template" data-id="${t.id}">✕</button></div>
    <textarea class="code" data-tpl="${t.id}" data-field="text" style="margin-top:6px">${esc(t.text)}</textarea></div>`).join('') || '<div class="empty">No templates. Add at least two to compare.</div>'}</div>
  <h4>evaluation_settings</h4>
  <div class="row"><label class="inline">score scale 1–<input type="number" min="3" max="10" data-setting="scale" value="${S.settings.scale}"></label>
    <label class="inline">generator <select data-setting="generatorModel" style="width:auto">${['sonnet', 'haiku', 'opus'].map((m) => `<option ${S.settings.generatorModel === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
    <label class="inline">evaluator <select data-setting="evaluatorModel" style="width:auto">${['sonnet', 'haiku', 'opus'].map((m) => `<option ${S.settings.evaluatorModel === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
    <label class="inline"><input type="checkbox" data-setting="shuffle" ${S.settings.shuffle ? 'checked' : ''}> shuffle output order for the evaluator</label></div>
  <div class="row" style="margin-top:12px"><button class="primary" data-action="run" ${busy('run') || !sampled.length || !S.templates.length || !S.criteria.length ? 'disabled' : ''}>${S.runs.length ? 'Run again with edited templates' : 'Run'} on ${sampled.length} sampled inputs</button>
  <span class="small muted">${!sampled.length ? 'Sample inputs in the Data tab first. ' : ''}${!S.criteria.length ? 'Add criteria first.' : ''}</span></div>${jobView('run')}
  </div>
  ${run ? renderRunResults(run) : ''}`;
}
function renderRunResults(run) {
  const sel = UI.selected;
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Results</h3>
    <label class="inline small">round <select data-action="pick-run" style="width:auto">${S.runs.map((r, i) => `<option value="${r.id}" ${r.id === run.id ? 'selected' : ''}>#${i + 1} · ${new Date(r.createdAt).toLocaleString()}</option>`).join('')}</select></label></div>
    ${run.errors?.length ? `<div class="job error">${run.errors.length} evaluation call(s) failed validation and were skipped.</div>` : ''}
    <h4>performance_overview — wins per criterion</h4>${winBars({ criteria: run.criteria, templates: run.templates, comparisons: run.comparisons, performance: run.performance })}
  </div>
  <div style="display:grid;grid-template-columns:${sel ? '1.3fr 1fr' : '1fr'};gap:16px;align-items:start">
  <div class="panel"><h4 style="margin-top:0">outputs & evaluations — click a score to see the explanation and evidence</h4>
  <table><tr><th style="width:22%">input</th>${run.templates.map((t) => `<th style="color:${tColor(run.templates, t.id)}">${esc(t.name)}</th>`).join('')}</tr>
  ${run.inputs.map((inp) => `<tr><td class="small">${esc(inp.text)}</td>${run.templates.map((t) => {
    const o = run.outputs.find((x) => x.inputId === inp.id && x.templateId === t.id);
    const scores = run.criteria.map((c) => {
      const comp = run.comparisons.find((x) => x.inputId === inp.id && x.criterionId === c.id);
      const v = comp?.scores[t.id];
      const isSel = sel && sel.inputId === inp.id && sel.criterionId === c.id;
      return v == null ? '' : `<span class="score-pill" style="background:${scoreColor(v, run.settings.scale)};${isSel ? 'outline:2px solid #000' : ''}" title="${esc(c.name)}${comp.winner === t.id ? ' (winner)' : ''}" data-action="select-eval" data-input="${inp.id}" data-criterion="${c.id}">${esc(c.name.slice(0, 3))} ${Math.round(v)}${comp.winner === t.id ? '★' : ''}</span>`;
    }).join('');
    return `<td><div>${scores}</div><div class="output small">${o?.error ? `<span class="lose">generation failed: ${esc(o.error)}</span>` : esc(o?.text || '')}</div></td>`;
  }).join('')}</tr>`).join('')}</table></div>
  ${sel ? `<div class="panel detail">${renderEvalDetail(run, sel)}</div>` : ''}</div>`;
}
/** P8: selected_evaluation → explanation, scores, evidence_fragments → highlighted_outputs */
function renderEvalDetail(src, sel) {
  const ev = src.evaluations.find((e) => e.inputId === sel.inputId && e.criterionId === sel.criterionId); // selected_evaluation
  if (!ev) return '<div class="empty">No evaluation for this cell.</div>';
  const nameOfLabel = (l) => tName(src.templates, ev.labelMap?.[l]);
  const explanation = ev.explanation.replace(/\bOutput\s+([A-Z])\b/g, (m, l) => (ev.labelMap?.[l] ? `<b>${esc(nameOfLabel(l))}</b>` : m)); // evaluation_explanation
  const crit = src.criteria.find((c) => c.id === sel.criterionId);
  const scale = src.settings?.scale || S.settings.scale;
  return `<div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(crit?.name)}</h3><button class="small" data-action="close-detail">✕</button></div>
  <p class="small muted">${esc(crit?.description)}</p>
  <h4>evaluation_scores</h4>${Object.entries(ev.scores).map(([tid, v]) => `<div class="bar-row" style="grid-template-columns:110px 1fr 40px"><span>${esc(tName(src.templates, tid))}</span><div class="bar"><div style="width:${(100 * v) / scale}%;background:${tColor(src.templates, tid)}"></div></div><b>${v}/${scale}</b></div>`).join('')}
  <h4>evaluation_explanation</h4><p>${explanation}</p>
  <h4>highlighted_outputs — evidence quoted by the evaluator</h4>
  ${Object.keys(ev.scores).map((tid) => { const o = src.outputs.find((x) => x.inputId === sel.inputId && x.templateId === tid); return `<div class="card" style="margin-bottom:8px;border-left:4px solid ${tColor(src.templates, tid)}"><b>${esc(tName(src.templates, tid))}</b><div class="output full small">${highlight(o?.text, ev.evidence[tid])}</div></div>`; }).join('')}`;
}

// ---------- Validate tab: P9 ----------
function renderValidate() {
  const run = S.runs.find((r) => r.id === UI.valRunId) || S.runs[S.runs.length - 1];
  const V = S.validation; const labelOf = (sid) => V.judgments.find((j) => j.sampleId === sid)?.label;
  const res = V.result;
  return `<h2>Validate the evaluator</h2><p class="hint">Pick outputs, judge them yourself, and check how often the LLM evaluator agrees with your ground truth.</p>
  ${!run ? '<div class="empty">Do a run first (Run & compare tab).</div>' : `
  <div class="panel"><div class="row"><h3 style="margin:0">1 · Select validation_samples</h3><select data-action="val-run" style="width:auto">${S.runs.map((r, i) => `<option value="${r.id}" ${r.id === run.id ? 'selected' : ''}>round #${i + 1}</option>`).join('')}</select></div>
  <table style="margin-top:8px"><tr><th>input</th>${run.criteria.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr>${run.inputs.map((inp) => `<tr><td class="small">${esc(inp.text.slice(0, 120))}</td>${run.criteria.map((c) => { const id = `${run.id}:${inp.id}:${c.id}`; const has = V.samples.some((s) => s.id === id); return `<td>${has ? '<span class="small win">✓ added</span>' : `<button class="small" data-action="val-add" data-run="${run.id}" data-input="${inp.id}" data-criterion="${c.id}">+ add</button>`}</td>`; }).join('')}</tr>`).join('')}</table>
  <button class="small" style="margin-top:6px" data-action="val-add-all" data-run="${run.id}">+ add all</button></div>`}
  ${V.samples.length ? `<div class="panel"><div class="row" style="justify-content:space-between"><h3 style="margin:0">2 · Judge: which output is better on the criterion? (ground_truth_judgments)</h3><button class="small" data-action="val-clear">Clear samples</button></div>
  ${V.samples.map((s) => `<div class="card" style="margin:10px 0"><div class="small"><b>${esc(cName(S.criteria, s.criterionId))}</b> · <span class="muted">${esc(s.input)}</span></div>
    <div class="grid-auto" style="margin-top:6px">${s.outputs.map((o) => `<div class="card ${labelOf(s.id) === o.templateId ? 'selected' : ''}"><div class="output small">${esc(o.text)}</div><button class="small ${labelOf(s.id) === o.templateId ? 'chosen' : ''}" data-action="val-label" data-sample="${s.id}" data-label="${o.templateId}">This one is better</button><span class="small muted"> (${esc(o.name)})</span></div>`).join('')}</div>
    <button class="small ${labelOf(s.id) === 'tie' ? 'chosen' : ''}" data-action="val-label" data-sample="${s.id}" data-label="tie" style="margin-top:6px">Tie</button>
    ${res ? (() => { const r = res.rows.find((x) => x.sampleId === s.id); return r ? ` <span class="small ${r.match ? 'win' : 'lose'}">evaluator chose ${esc(r.modelWinner === 'tie' ? 'tie' : s.outputs.find((o) => o.templateId === r.modelWinner)?.name || r.modelWinner)} — ${r.match ? 'agrees' : 'disagrees'}</span>` : ''; })() : ''}
  </div>`).join('')}
  <button class="primary" data-action="val-run-eval" ${busy('validate') || !V.judgments.length ? 'disabled' : ''}>3 · Run evaluator on ${V.judgments.length} judged samples</button>${jobView('validate')}</div>` : ''}
  ${res ? `<div class="panel"><h3 style="margin-top:0">validation_accuracy — overall ${pct(res.overall)}</h3>${ratioBars(res.perCriterion, S.criteria, 'accuracy', 'accuracy')}</div>` : ''}`;
}

// ---------- Experiment tab: P10 (experiment), P11 (second evaluator), P12/P13 (filters) ----------
function renderExperiment() {
  const exp = S.experiments.find((e) => e.id === UI.experimentId) || S.experiments[S.experiments.length - 1];
  const hasClusters = Object.keys(S.clusters).length > 0;
  return `<h2>Experiment</h2><p class="hint">Run a larger, repeated comparison on inputs sampled across clusters, check evaluator consistency (test-retest) and agreement with a second evaluator (inter-rater).</p>
  <div class="panel"><h3 style="margin-top:0">experiment_settings</h3>
  <div class="grid2"><div><h4>templates</h4>${S.templates.map((t) => `<label class="inline" style="margin-right:12px"><input type="checkbox" name="exp-t" value="${t.id}" checked> ${esc(t.name)}</label>`).join('')}
  <h4>criteria</h4>${S.criteria.map((c) => `<label class="inline" style="margin-right:12px"><input type="checkbox" name="exp-c" value="${c.id}" checked> ${esc(c.name)}</label>`).join('')}</div>
  <div><h4>sampling & repetition</h4><label class="inline">inputs per ${hasClusters ? 'cluster' : 'dataset (not clustered)'} <input type="number" id="exp-per" min="1" value="${hasClusters ? 2 : 6}"></label><br><br>
  <label class="inline">evaluation trials <input type="number" id="exp-trials" min="1" max="5" value="2"></label>
  <div class="small muted">Each input is evaluated this many times (output order shuffled) to measure test-retest reliability.</div></div></div>
  <button class="primary" style="margin-top:10px" data-action="run-experiment" ${busy('experiment') || !S.dataset.length ? 'disabled' : ''}>Run experiment</button>${jobView('experiment')}</div>
  ${exp ? renderExperimentResults(exp) : ''}`;
}
function renderExperimentResults(exp) {
  const ir = exp.interRater;
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3 style="margin:0">experiment_overview</h3>
    <select data-action="pick-exp" style="width:auto">${S.experiments.map((e, i) => `<option value="${e.id}" ${e.id === exp.id ? 'selected' : ''}>experiment #${i + 1} · ${e.inputs.length} inputs</option>`).join('')}</select></div>
  <p class="small muted">${exp.inputs.length} inputs × ${exp.templates.length} templates × ${exp.settings.trials} trials. Click a bar segment to list those samples.</p>
  ${exp.errors?.length ? `<div class="job error">${exp.errors.length} evaluation call(s) failed and were skipped.</div>` : ''}
  <h4>experiment_comparisons — wins (scores averaged over trials)</h4>${winBars({ criteria: exp.criteria, templates: exp.templates, comparisons: exp.comparisons, performance: exp.performance, action: 'exp-filter', ctx: exp.id })}
  <h4>test_retest_reliability — same winner across all trials</h4>${ratioBars(exp.reliability, exp.criteria, 'reliability', 'consistent')}
  </div>
  <div class="panel"><h3 style="margin-top:0">Inter-rater check (model_4)</h3>
  <div class="row"><label class="inline">second evaluator <select id="alt-model" style="width:auto">${['haiku', 'sonnet', 'opus'].map((m) => `<option ${m === S.modelRoles.alt_evaluator ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
  <button data-action="inter-rater" data-id="${exp.id}" ${busy('interrater') ? 'disabled' : ''}>${ir ? 'Re-run' : 'Run'} second evaluator</button></div>${jobView('interrater')}
  ${ir ? `<h4>inter_rater_overview — agreement on the winner (${esc(ir.model)}) · click green/red to list samples</h4>${ratioBars(ir.reliability, exp.criteria, 'agreement', 'agree', 'agree-filter', exp.id)}` : ''}
  </div>
  ${UI.filtered ? renderFiltered(exp) : ''}`;
}
/** P12 filtered_experiment_samples / P13 filtered_agreement_samples */
function renderFiltered(exp) {
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(UI.filterLabel)} (${UI.filtered.length})</h3><button class="small" data-action="close-filter">✕</button></div>
  ${UI.filtered.map((s) => `<div class="card" style="margin:10px 0"><div class="small"><b>${esc(s.input?.text)}</b></div>
    <div class="grid-auto" style="margin-top:6px">${s.outputs.map((o) => `<div class="card" style="border-left:4px solid ${tColor(exp.templates, o.templateId)}"><b class="small">${esc(tName(exp.templates, o.templateId))}</b>
      ${s.evaluations.map((e) => `<span class="score-pill" style="background:${scoreColor(e.scores[o.templateId], S.settings.scale)}" title="${e.alt ? 'second evaluator' : `trial ${e.trial + 1}`}">${e.alt ? '2nd' : `t${e.trial + 1}`} ${e.scores[o.templateId]}</span>`).join('')}
      <div class="output small">${highlight(o.text, s.evaluations.flatMap((e) => e.evidence[o.templateId] || []))}</div></div>`).join('')}</div>
    ${s.evaluations.map((e) => `<div class="small" style="margin-top:4px"><b>${e.alt ? 'Second evaluator' : `Trial ${e.trial + 1}`}:</b> ${esc(e.explanation).replace(/\bOutput\s+([A-Z])\b/g, (m, l) => (e.labelMap?.[l] ? `<b>${esc(tName(exp.templates, e.labelMap[l]))}</b>` : m))}</div>`).join('')}
  </div>`).join('') || '<div class="empty">No samples match.</div>'}</div>`;
}

// ---------- Upload tab: P15 ----------
function renderUpload() {
  const up = S.uploads.find((u) => u.id === UI.uploadId) || S.uploads[S.uploads.length - 1];
  return `<h2>Evaluate uploaded outputs</h2><p class="hint">Already have outputs from other systems? Upload a CSV with an <code>input</code> column and one column per system; they are evaluated on your current task and criteria.</p>
  <div class="panel"><div class="row"><input type="file" id="upload-file" accept=".csv"><input type="text" id="upload-name" placeholder="name (optional)" style="width:200px"></div>
  <textarea id="upload-text" rows="5" class="code" placeholder='input,system_a,system_b\n"Where is my order?","Sorry! It ships today.","Your order is delayed."'></textarea>
  <button class="primary" data-action="upload-run" ${busy('upload') || !S.criteria.length ? 'disabled' : ''} style="margin-top:6px">Evaluate</button>${jobView('upload')}</div>
  ${up ? `<div class="panel"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(up.name)}</h3><select data-action="pick-upload" style="width:auto">${S.uploads.map((u) => `<option value="${u.id}" ${u.id === up.id ? 'selected' : ''}>${esc(u.name)} · ${new Date(u.createdAt).toLocaleString()}</option>`).join('')}</select></div>
    <h4>uploaded_performance</h4>${winBars({ criteria: up.criteria, templates: up.systems, comparisons: up.comparisons, performance: up.performance })}
    <h4>uploaded_comparisons</h4><table><tr><th>input</th>${up.criteria.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr>${up.inputs.map((inp) => `<tr><td class="small">${esc(inp.text)}</td>${up.criteria.map((c) => { const cp = up.comparisons.find((x) => x.inputId === inp.id && x.criterionId === c.id); return `<td class="small score-cell" data-action="upload-detail" data-input="${inp.id}" data-criterion="${c.id}">${cp ? `<span style="color:${tColor(up.systems, cp.winner)}">${esc(tName(up.systems, cp.winner))}</span> <span class="muted">${Object.values(cp.scores).join(' / ')}</span>` : '–'}</td>`; }).join('')}</tr>`).join('')}</table>
    ${UI.uploadSel ? `<div style="margin-top:12px">${renderEvalDetail({ ...up, templates: up.systems }, UI.uploadSel)}</div>` : ''}
  </div>` : ''}`;
}

// ---------- History tab: P14 ----------
function historyChart(sessions) {
  if (!sessions.length) return '';
  const W = 640, H = 200, pad = 32;
  const names = [...new Set(sessions.flatMap((s) => s.winRates.map((w) => w.name)))];
  const x = (i) => pad + (sessions.length === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (sessions.length - 1));
  const y = (v) => H - pad - v * (H - 2 * pad);
  const lines = names.map((n, k) => {
    const pts = sessions.map((s, i) => { const w = s.winRates.find((r) => r.name === n); return w ? [x(i), y(w.winRate)] : null; }).filter(Boolean);
    return `<polyline fill="none" stroke="${COLORS[k % COLORS.length]}" stroke-width="2" points="${pts.map((p) => p.join(',')).join(' ')}"/>${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${COLORS[k % COLORS.length]}"/>`).join('')}`;
  }).join('');
  const hits = sessions.map((s, i) => `<rect x="${x(i) - 12}" y="${pad - 10}" width="24" height="${H - 2 * pad + 20}" fill="${UI.historySel === s.id ? '#dbe4ff' : 'transparent'}" style="cursor:pointer" data-action="history-pick" data-id="${s.id}"><title>${s.kind} ${new Date(s.createdAt).toLocaleString()}</title></rect><text x="${x(i)}" y="${H - 8}" text-anchor="middle">${s.kind === 'experiment' ? 'E' : 'R'}${i + 1}</text>`).join('');
  return `<svg width="${W}" height="${H}">${hits}<line x1="${pad}" x2="${W - pad}" y1="${y(0)}" y2="${y(0)}" stroke="#dee2e6"/><text x="4" y="${y(1) + 4}">100%</text><text x="4" y="${y(0) + 4}">0%</text>${lines}</svg>
  <div class="legend">${names.map((n, k) => `<span><span class="swatch" style="background:${COLORS[k % COLORS.length]}"></span>${esc(n)}</span>`).join('')}</div>`;
}
function renderHistory() {
  const sessions = UI.history; const sel = sessions.find((s) => s.id === UI.historySel);
  return `<h2>History</h2><p class="hint">Every run and experiment is saved as a session. Win rates over sessions are shown below; click a session to inspect it and restore an earlier template or criterion.</p>
  <div class="panel"><h3 style="margin-top:0">evaluation_history — win rate per template name</h3>${sessions.length ? historyChart(sessions) : '<div class="empty">No sessions yet.</div>'}</div>
  ${sel ? `<div class="panel"><h3 style="margin-top:0">${sel.kind} · ${new Date(sel.createdAt).toLocaleString()} · ${sel.nInputs} inputs</h3>
  <div class="grid2"><div><h4>templates</h4>${sel.templates.map((t) => `<div class="card" style="margin-bottom:6px"><div class="row" style="justify-content:space-between"><b>${esc(t.name)}</b><button class="small" data-action="history-restore" data-type="template" data-id="${t.id}">Restore</button></div><div class="output small" style="font-family:ui-monospace,monospace">${esc(t.text)}</div></div>`).join('')}</div>
  <div><h4>criteria</h4>${sel.criteria.map((c) => `<div class="card" style="margin-bottom:6px"><div class="row" style="justify-content:space-between"><b>${esc(c.name)}</b><button class="small" data-action="history-restore" data-type="criterion" data-id="${c.id}">Restore</button></div><div class="small">${esc(c.description)}</div></div>`).join('')}</div></div></div>` : ''}`;
}

// ---------- render ----------
function render() {
  if (!S) return;
  const active = document.activeElement; const activeId = active?.id; const pos = active?.selectionStart;
  $('#tabs').innerHTML = TABS.map(([k, label, p]) => `<button class="${UI.tab === k ? 'active' : ''}" data-action="tab" data-tab="${k}">${label}<small>${p}</small></button>`).join('');
  $('#sidebar').innerHTML = renderSidebar();
  $('#main').innerHTML = { data: renderData, criteria: renderCriteria, run: renderRun, validate: renderValidate, experiment: renderExperiment, upload: renderUpload, history: renderHistory }[UI.tab]();
  if (activeId && document.getElementById(activeId)) { const el = document.getElementById(activeId); el.focus(); if (pos != null && el.setSelectionRange) el.setSelectionRange(pos, pos); }
}

const readFile = (input) => new Promise((res) => { const f = input?.files?.[0]; if (!f) return res(null); const r = new FileReader(); r.onload = () => res(r.result); r.readAsText(f); });

// ---------- actions ----------
const actions = {
  tab: async (el) => { UI.tab = el.dataset.tab; if (UI.tab === 'history') UI.history = await api('GET', '/api/history'); render(); },
  'sample-project': async () => { if (S.dataset.length && !confirm('Replace task, criteria, templates and dataset with the example project?')) return; await api('POST', '/api/sample-project'); UI.tab = 'data'; await refresh(); toast('Example loaded. Next: Embed & cluster, then sample inputs.'); },
  reset: async () => { if (!confirm('Delete everything, including run history?')) return; await api('POST', '/api/reset'); Object.assign(UI, { runId: null, selected: null, suggestions: [], experimentId: null, filtered: null }); await refresh(); },
  'dismiss-job': (el) => { delete UI.jobs[el.dataset.key]; render(); },
  // P2–P4
  'load-dataset': async () => {
    const text = (await readFile($('#dataset-file'))) ?? $('#dataset-text').value;
    try { const r = await api('POST', '/api/dataset', { text, format: $('#dataset-format').value }); toast(`Loaded ${r.count} inputs`); await refresh(); } catch (e) { toast(e.message); }
  },
  cluster: () => runJob('cluster', '/api/cluster', { k: Number($('#k').value) }),
  'toggle-sample': async (el) => { const id = el.dataset.id; const ids = S.sampledIds.includes(id) ? S.sampledIds.filter((x) => x !== id) : [...S.sampledIds, id]; await api('PUT', '/api/sampled', { ids }); await refresh(); },
  'sample-diverse': async () => { await api('POST', '/api/sample-diverse', { perCluster: Number($('#per-cluster').value) }); await refresh(); },
  'sample-none': async () => { await api('PUT', '/api/sampled', { ids: [] }); await refresh(); },
  // P5–P7
  'add-crit': async () => {
    const name = $('#new-crit-name').value.trim(), description = $('#new-crit-desc').value.trim();
    if (!name || !description) return toast('A criterion needs a name and a description.');
    await api('PUT', '/api/criteria', { criteria: [...S.criteria, { name, description }] }); await refresh();
  },
  'del-crit': async (el) => { await api('PUT', '/api/criteria', { criteria: S.criteria.filter((c) => c.id !== el.dataset.id) }); await refresh(); },
  'dict-toggle': (el) => { const i = Number(el.dataset.i); UI.dictSel.has(i) ? UI.dictSel.delete(i) : UI.dictSel.add(i); render(); },
  'dict-add': async () => {
    const add = [...UI.dictSel].map((i) => UI.dictEdits[i] || dictionary[i]).map(({ name, description }) => ({ name, description }));
    await api('PUT', '/api/criteria', { criteria: [...S.criteria, ...add] }); UI.dictSel.clear(); UI.dictEdits = []; await refresh();
  },
  'review-criteria': () => runJob('review', '/api/criteria/review', {}, (r) => { UI.suggestions = r.suggestions; UI.selectedSuggestions = new Set(); if (!r.suggestions.length) toast('No revisions suggested — your criteria look fine.'); }),
  'toggle-suggestion': (el) => { const id = el.dataset.id; UI.selectedSuggestions.has(id) ? UI.selectedSuggestions.delete(id) : UI.selectedSuggestions.add(id); render(); },
  'apply-suggestions': async () => {
    let crit = [...S.criteria];
    for (const sg of UI.suggestions.filter((x) => UI.selectedSuggestions.has(x.id))) {
      const at = crit.findIndex((c) => sg.criterion_ids.includes(c.id));
      if (at < 0) continue; // already replaced by an earlier suggestion
      crit = crit.filter((c) => !sg.criterion_ids.includes(c.id));
      crit.splice(Math.min(at, crit.length), 0, ...sg.criteria.map((c) => ({ name: c.name, description: c.description })));
    }
    await api('PUT', '/api/criteria', { criteria: crit });
    UI.suggestions = []; UI.selectedSuggestions = new Set(); await refresh(); toast('Criteria updated. Review again to continue refining.');
  },
  'dismiss-suggestions': () => { UI.suggestions = []; UI.selectedSuggestions = new Set(); render(); },
  // P1 + P8
  'add-template': async () => { const n = S.templates.length + 1; await api('PUT', '/api/templates', { templates: [...S.templates, { name: `Template ${n}`, text: '{{task}}\n\n{{input}}' }] }); await refresh(); },
  'del-template': async (el) => { await api('PUT', '/api/templates', { templates: S.templates.filter((t) => t.id !== el.dataset.id) }); await refresh(); },
  run: () => runJob('run', '/api/runs', {}, (r) => { UI.runId = r.runId; UI.selected = null; }),
  'select-eval': (el) => { UI.selected = { inputId: el.dataset.input, criterionId: el.dataset.criterion }; render(); },
  'close-detail': () => { UI.selected = null; UI.uploadSel = null; render(); },
  // P9
  'val-add': async (el) => { await api('POST', '/api/validation/samples', { runId: el.dataset.run, picks: [{ inputId: el.dataset.input, criterionId: el.dataset.criterion }] }); await refresh(); },
  'val-add-all': async (el) => { const run = S.runs.find((r) => r.id === el.dataset.run); await api('POST', '/api/validation/samples', { runId: run.id, picks: run.inputs.flatMap((i) => run.criteria.map((c) => ({ inputId: i.id, criterionId: c.id }))) }); await refresh(); },
  'val-label': async (el) => { const j = S.validation.judgments.filter((x) => x.sampleId !== el.dataset.sample); j.push({ sampleId: el.dataset.sample, label: el.dataset.label }); await api('PUT', '/api/validation/judgments', { judgments: j }); await refresh(); },
  'val-clear': async () => { await api('POST', '/api/validation/clear'); await refresh(); },
  'val-run-eval': () => runJob('validate', '/api/validation/run', {}),
  // P10–P13
  'run-experiment': () => {
    const templateIds = [...document.querySelectorAll('input[name=exp-t]:checked')].map((x) => x.value);
    const criterionIds = [...document.querySelectorAll('input[name=exp-c]:checked')].map((x) => x.value);
    runJob('experiment', '/api/experiments', { templateIds, criterionIds, inputsPerCluster: Number($('#exp-per').value), trials: Number($('#exp-trials').value) }, (r) => { UI.experimentId = r.experimentId; UI.filtered = null; });
  },
  'inter-rater': (el) => runJob('interrater', '/api/inter-rater', { experimentId: el.dataset.id, model: $('#alt-model').value }),
  'exp-filter': async (el) => {
    const exp = S.experiments.find((e) => e.id === el.dataset.ctx);
    UI.filtered = await api('POST', '/api/filter', { experimentId: exp.id, kind: 'experiment', filter: { criterionId: el.dataset.criterion, winner: el.dataset.winner } });
    UI.filterLabel = `filtered_experiment_samples — ${cName(exp.criteria, el.dataset.criterion)}: ${tName(exp.templates, el.dataset.winner)} wins`; render();
  },
  'agree-filter': async (el) => {
    const exp = S.experiments.find((e) => e.id === el.dataset.ctx); const agree = el.dataset.agree === 'true';
    UI.filtered = await api('POST', '/api/filter', { experimentId: exp.id, kind: 'agreement', filter: { criterionId: el.dataset.criterion, agree } });
    UI.filterLabel = `filtered_agreement_samples — ${cName(exp.criteria, el.dataset.criterion)}: evaluators ${agree ? 'agree' : 'disagree'}`; render();
  },
  'close-filter': () => { UI.filtered = null; render(); },
  // P15
  'upload-run': async () => {
    const csv = (await readFile($('#upload-file'))) ?? $('#upload-text').value;
    if (!csv.trim()) return toast('Choose or paste a CSV first.');
    runJob('upload', '/api/uploads', { csv, name: $('#upload-name').value || $('#upload-file').files?.[0]?.name }, (r) => { UI.uploadId = r.uploadId; UI.uploadSel = null; });
  },
  'upload-detail': (el) => { UI.uploadSel = { inputId: el.dataset.input, criterionId: el.dataset.criterion }; render(); },
  // P14
  'history-pick': (el) => { UI.historySel = el.dataset.id; render(); },
  'history-restore': async (el) => {
    const { type, definition } = await api('POST', '/api/history/extract', { sessionId: UI.historySel, item: { type: el.dataset.type, id: el.dataset.id } }); // historical_definition
    if (type === 'template') {
      const exists = S.templates.some((t) => t.id === definition.id);
      const templates = exists ? S.templates.map((t) => (t.id === definition.id ? definition : t)) : [...S.templates, definition];
      await api('PUT', '/api/templates', { templates });
    } else {
      const exists = S.criteria.some((c) => c.id === definition.id);
      await api('PUT', '/api/criteria', { criteria: exists ? S.criteria.map((c) => (c.id === definition.id ? definition : c)) : [...S.criteria, definition] });
    }
    toast(`Restored ${type} “${definition.name}”.`); await refresh();
  },
};

const changeActions = {
  'pick-run': (el) => { UI.runId = el.value; UI.selected = null; render(); },
  'pick-exp': (el) => { UI.experimentId = el.value; UI.filtered = null; render(); },
  'pick-upload': (el) => { UI.uploadId = el.value; UI.uploadSel = null; render(); },
  'val-run': (el) => { UI.valRunId = el.value; render(); },
  'cluster-filter': (el) => { UI.clusterFilter = el.value; render(); },
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT' || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) { try { await fn(el); } catch (err) { toast(err.message); } }
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  try {
    if (el.dataset.action && changeActions[el.dataset.action]) return changeActions[el.dataset.action](el);
    if (el.id === 'task') { S.task = el.value; await api('PUT', '/api/task', { task: el.value }); return; }
    if (el.dataset.crit) { const c = S.criteria.find((x) => x.id === el.dataset.crit); c[el.dataset.field] = el.value; await api('PUT', '/api/criteria', { criteria: S.criteria }); renderSidebarOnly(); return; }
    if (el.dataset.tpl) { const t = S.templates.find((x) => x.id === el.dataset.tpl); t[el.dataset.field] = el.value; await api('PUT', '/api/templates', { templates: S.templates }); renderSidebarOnly(); return; }
    if (el.dataset.setting) { const k = el.dataset.setting; const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value; S.settings = await api('PUT', '/api/settings', { [k]: v }); renderSidebarOnly(); return; }
    if (el.dataset.sug) { const sg = UI.suggestions.find((x) => x.id === el.dataset.sug); sg.criteria[Number(el.dataset.k)][el.dataset.field] = el.value; return; }
    if (el.dataset.dict) { const i = Number(el.dataset.dict); UI.dictEdits[i] = { ...(UI.dictEdits[i] || dictionary[i]), [el.dataset.field]: el.value }; return; }
  } catch (err) { toast(err.message); }
});
function renderSidebarOnly() { $('#sidebar').innerHTML = renderSidebar(); }

(async () => { dictionary = await api('GET', '/api/dictionary'); await refresh(); })();
