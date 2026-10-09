// Workspace: processes 1-4. Names follow design.json identifiers (r1 … r16).
import { api, el, $, highlightJson, summarizeSteps } from './util.js';
import { renderChart } from './render.js';
import { initTraining, refreshModelBadge } from './training-view.js';

let V; // vocabulary from the server (steps, marks, …)
const S = {
  table: null,   // r1 id
  meta: null,    // r3
  rounds: [],    // P1 rounds: {query (r4), trace [r5_1..r5_6], charts r6 + specs r7}
  round: null,
  chosen: null,  // P2 r9: {chart, versions: [{label, steps (r11), spec (r12), source}], active}
  step: null,    // P3 r13
};

/* ---------------- r1 / r3 ---------------- */
async function loadTables(selectId) {
  const tables = await api('/api/tables');
  const sel = $('#table-select');
  sel.innerHTML = '';
  for (const t of tables) sel.append(el('option', { value: t.id }, `${t.name}${t.kind === 'upload' ? ' (uploaded)' : ''}`));
  sel.value = selectId || S.table || tables[0]?.id;
  await chooseTable(sel.value);
}

async function chooseTable(id) {
  S.table = id;
  // tool_2 extract: r1 -> r3
  const [meta, rows] = await Promise.all([api(`/api/tables/${encodeURIComponent(id)}/meta`), api(`/api/tables/${encodeURIComponent(id)}/rows`)]);
  S.meta = meta;
  $('#meta-list').replaceChildren(...meta.columns.map((c) => el('li', {},
    el('span.type.' + c.type, { title: c.type }, c.type[0].toUpperCase()), c.name,
    el('span.stat', { title: statText(c) }, statText(c)))));
  $('#row-count').textContent = `${meta.rowCount} rows`;
  const head = el('tr', {}, ...meta.columns.map((c) => el('th', {}, c.name)));
  const body = rows.slice(0, 200).map((r) => el('tr', {}, ...meta.columns.map((c) => el('td', {}, r[c.name] ?? ''))));
  $('#table-preview').replaceChildren(el('table', {}, el('thead', {}, head), el('tbody', {}, ...body)));
  closeDetail();
}

const statText = (c) => c.type === 'nominal' ? `${c.distinct} values` : `${c.min} – ${c.max}`;

/* ---------------- Process 1 ---------------- */
const P1_STAGES = [
  ['columns', 'model_1 select · columns'], ['filters', 'expand · filters'], ['aggregate', 'expand · aggregate'],
  ['mark', 'expand · mark'], ['encoding', 'expand · encoding'], ['sort', 'expand · sort'],
  ['valid', 'tool select · validate'], ['compose', 'tool compose · spec'], ['render', 'render'],
];

function progress(stages, current, failed, counts = {}) {
  const box = $('#progress');
  box.classList.remove('hidden');
  const idx = stages.findIndex(([k]) => k === current);
  box.replaceChildren(...stages.map(([k, label], i) => el(`span.p${i < idx || current === 'done' ? '.done' : i === idx ? (failed ? '.failed' : '.running') : ''}`, {},
    label, counts[k] !== undefined ? ` (${counts[k]})` : '')));
}

function showError(msg) {
  const e = $('#error');
  e.textContent = msg || '';
  e.classList.toggle('hidden', !msg);
}

function renderTrace(trace) {
  $('#trace').classList.toggle('hidden', !trace.length);
  $('#trace-body').replaceChildren(...trace.map((cands, i) => el('div.round', {},
    el('b', {}, `r5_${i + 1} — after ${V.STEPS[i]} (${cands.length})`),
    ...cands.map((c) => el('code', {}, `${c.id}: ${JSON.stringify(c.steps)}`)))));
}

async function runRound(query) {
  showError('');
  closeDetail();
  $('#run-btn').disabled = true;
  const counts = {};
  const trace = [];
  let stage = 'columns';
  try {
    progress(P1_STAGES, stage);
    // model_1 select: r1 + r2 + r3 + r4 -> r5_1*
    let { candidates } = await api('/api/p1/select', { table: S.table, query });
    trace.push(candidates); counts.columns = candidates.length; renderTrace(trace);
    // model_1 expand ×5: r5_k* -> r5_k+1*
    for (const step of V.STEPS.slice(1)) {
      stage = step; progress(P1_STAGES, stage, false, counts);
      ({ candidates } = await api('/api/p1/expand', { table: S.table, query, candidates }));
      trace.push(candidates); counts[step] = candidates.length; renderTrace(trace);
    }
    // tool_2 select: r5_6* -> r6*
    stage = 'valid'; progress(P1_STAGES, stage, false, counts);
    ({ candidates } = await api('/api/p1/select-valid', { table: S.table, candidates }));
    counts.valid = candidates.length;
    if (!candidates.length) throw new Error('No candidate survived validation. Rephrase the request and run again.');
    // tool_2 compose: r6* -> r7*
    stage = 'compose'; progress(P1_STAGES, stage, false, counts);
    const { specs } = await api('/api/compose', { table: S.table, steps: candidates.map((c) => c.steps) });
    const round = { n: S.rounds.length + 1, query, table: S.table, trace, charts: candidates.map((c, i) => ({ ...c, spec: specs[i] })) };
    S.rounds.push(round);
    stage = 'render'; progress(P1_STAGES, stage, false, counts);
    await showRound(round);
    progress(P1_STAGES, 'done', false, counts);
    updateHistory();
  } catch (e) {
    progress(P1_STAGES, stage, true, counts);
    showError(e.message);
  } finally {
    $('#run-btn').disabled = false;
  }
}

// tool_3 translate: r7* -> r8* (gallery)
async function showRound(round) {
  S.round = round;
  if (round.table !== S.table) { $('#table-select').value = round.table; await chooseTable(round.table); }
  $('#request').value = round.query;
  renderTrace(round.trace);
  $('#gallery-empty').classList.add('hidden');
  const cards = round.charts.map((c) => {
    const vis = el('div.vis');
    const card = el('div.card.chart-card', { 'data-id': c.id, onclick: () => openDetail(c) }, vis,
      el('div.chips', {}, ...summarizeSteps(c.steps).map((t) => el('span.chip', {}, t))));
    return [card, vis, c];
  });
  $('#gallery').replaceChildren(...cards.map(([card]) => card));
  await Promise.all(cards.map(([, vis, c]) => renderChart(vis, c.spec)));
}

function updateHistory() {
  const sel = $('#history');
  sel.replaceChildren(el('option', { value: '' }, `History (${S.rounds.length})`),
    ...S.rounds.map((r, i) => el('option', { value: i }, `#${r.n} ${r.query.slice(0, 40)} — ${r.charts.length} charts`)));
}

/* ---------------- Process 2: choose a chart ---------------- */
function openDetail(chart) {
  // human_2 select (r9) -> tool_2 extract: r10 + r11 + r12
  S.chosen = { chart, versions: [{ label: 'v1', steps: chart.steps, spec: chart.spec, source: 'generated' }], active: 0 };
  S.step = null;
  document.querySelectorAll('.chart-card').forEach((c) => c.classList.toggle('chosen', c.dataset.id === chart.id));
  $('#detail').classList.remove('hidden');
  $('#detail-id').textContent = chart.id;
  showVersion(0);
}

function closeDetail() {
  S.chosen = null;
  $('#detail').classList.add('hidden');
  document.querySelectorAll('.chart-card').forEach((c) => c.classList.remove('chosen'));
}

const current = () => S.chosen.versions[S.chosen.active];

function showVersion(i) {
  S.chosen.active = i;
  $('#versions').replaceChildren(...S.chosen.versions.map((v, j) => el(`button${j === i ? '.active' : ''}`, { title: v.source, onclick: () => showVersion(j) }, v.label)));
  renderChart($('#detail-chart'), current().spec, { height: 240 });
  $('#spec-view').innerHTML = highlightJson(current().spec);
  renderSteps();
  if (!$('#sub-props').classList.contains('hidden')) renderProps();
}

function addVersion(v) {
  S.chosen.versions.push({ ...v, label: `v${S.chosen.versions.length + 1}` });
  showVersion(S.chosen.versions.length - 1);
}

/* ---------------- Process 3: edit one step, model re-expands later steps ---------------- */
function renderSteps() {
  const v = current();
  const box = $('#sub-steps');
  const stale = v.source === 'properties' ? el('p.note', {}, 'This version was edited in Properties; the step record below is from the version it was based on.') : null;
  box.replaceChildren(stale || '', el('p.note', {}, 'Pick a step to change it. Later steps are rebuilt by model_1.'),
    ...V.STEPS.map((s, i) => {
      const selected = S.step === s;
      const node = el(`div.step${selected ? '.selected' : ''}`, {},
        el('div.step-head', {}, el('span.n', {}, i + 1), el('b', {}, s),
          el('button.ghost', { onclick: () => { S.step = selected ? null : s; renderSteps(); } }, selected ? 'Cancel' : 'Edit')),
        el('div.step-val', {}, JSON.stringify(v.steps[s])));
      if (selected) node.append(stepEditor(s, v.steps));
      return node;
    }));
}

function stepEditor(step, steps) {
  const cols = S.meta.columns;
  let value = structuredClone(steps[step]);
  const wrap = el('div.editor');
  const sel = (options, val, onchange) => el('select', { onchange: (e) => onchange(e.target.value) },
    ...options.map((o) => el('option', { value: o.value ?? o, selected: (o.value ?? o) === val }, o.label ?? o)));
  const draw = () => {
    wrap.replaceChildren();
    if (step === 'columns') {
      wrap.append(el('div.opts', {}, ...cols.map((c) => el('label', {},
        el('input', { type: 'checkbox', checked: value.includes(c.name), onchange: (e) => { value = e.target.checked ? [...value, c.name] : value.filter((x) => x !== c.name); } }), c.name))));
    } else if (step === 'filters') {
      value.forEach((f, i) => wrap.append(el('div.row', {},
        sel(cols.map((c) => c.name), f.field, (x) => { f.field = x; }),
        sel(V.FILTER_OPS, f.op, (x) => { f.op = x; }),
        el('input', { value: Array.isArray(f.value) ? f.value.join(', ') : f.value, placeholder: 'value (comma-separated for oneOf)', oninput: (e) => { f.value = parseFilterValue(e.target.value, f, cols); } }),
        el('button.ghost', { onclick: () => { value.splice(i, 1); draw(); } }, '−'))));
      wrap.append(el('button.ghost', { onclick: () => { value.push({ field: cols[0].name, op: '==', value: '' }); draw(); } }, '+ filter'));
    } else if (step === 'aggregate') {
      const quant = steps.columns.filter((n) => cols.find((c) => c.name === n)?.type === 'quantitative');
      wrap.append(el('div.row', {}, 'op', sel(V.AGG_OPS, value.op, (x) => { value.op = x; if (x === 'none' || x === 'count') value.field = null; else value.field ??= quant[0] ?? null; draw(); }),
        'field', sel([{ value: '', label: '—' }, ...quant], value.field ?? '', (x) => { value.field = x || null; })));
    } else if (step === 'mark') {
      wrap.append(el('div.seg', {}, ...V.MARKS.map((m) => el(`button${m === value ? '.on' : ''}`, { onclick: () => { value = m; draw(); } }, m))));
    } else if (step === 'encoding') {
      const fields = [...steps.columns, ...(steps.aggregate?.op === 'count' ? [V.COUNT_FIELD] : [])];
      wrap.append(...V.CHANNELS.map((ch) => el('div.row', {}, el('span', { style: 'width:50px' }, ch),
        sel([{ value: '', label: '—' }, ...fields], value[ch] ?? '', (x) => { if (x) value[ch] = x; else delete value[ch]; }))));
    } else if (step === 'sort') {
      wrap.append(el('div.row', {}, 'channel', sel(['none', 'x', 'y'], value.channel, (x) => { value.channel = x; }),
        'order', sel(['ascending', 'descending'], value.order, (x) => { value.order = x; })));
    }
    const isLast = step === V.STEPS[V.STEPS.length - 1];
    wrap.append(el('button.primary', { onclick: () => applyStepEdit(step, value) }, isLast ? 'Apply' : 'Apply & rebuild later steps'));
  };
  draw();
  return wrap;
}

function parseFilterValue(text, f, cols) {
  const isNum = cols.find((c) => c.name === f.field)?.type === 'quantitative';
  const conv = (s) => (isNum && s.trim() !== '' && !isNaN(+s) ? +s : s.trim());
  return f.op === 'oneOf' ? text.split(',').map(conv).filter((x) => x !== '') : conv(text);
}

async function applyStepEdit(step, value) {
  showError('');
  const base = current();
  // human_2 modify: r11_1 -> r11_2 ; tool_2 extract: r11_2 + r13 -> r14
  const edited = { ...base.steps, [step]: value };
  const stages = [['prefix', 'tool extract · keep steps ≤ ' + step], ...V.STEPS.slice(V.STEPS.indexOf(step) + 1).map((s) => [s, `model_1 expand · ${s}`]), ['compose', 'tool compose'], ['render', 'render']];
  let stage = 'prefix';
  try {
    progress(stages, stage);
    const { prefix } = await api('/api/p3/prefix', { table: S.table, steps: edited, step });
    // model_1 expand: r14 -> r15_1 -> … -> r11_3
    let candidates = [{ id: `${S.chosen.chart.id}'`, steps: prefix }];
    for (const s of V.STEPS.slice(V.STEPS.indexOf(step) + 1)) {
      stage = s; progress(stages, stage);
      ({ candidates } = await api('/api/p1/expand', { table: S.table, query: S.round.query, candidates, maxOptions: 1 }));
      candidates = candidates.slice(0, 1);
    }
    // tool_2 compose: r11_3 -> r12_2 ; tool_3 translate: -> r10_2
    stage = 'compose'; progress(stages, stage);
    const { specs } = await api('/api/compose', { table: S.table, steps: [candidates[0].steps] });
    stage = 'render'; progress(stages, stage);
    S.step = null;
    addVersion({ steps: candidates[0].steps, spec: specs[0], source: `step edit: ${step}` });
    progress(stages, 'done');
  } catch (e) {
    progress(stages, stage, true);
    showError(e.message);
  }
}

/* ---------------- Process 4: property editing ---------------- */
async function renderProps() {
  const box = $('#sub-props');
  const v = current();
  // tool_2 translate: r12 -> r16
  const { props } = await api('/api/p4/to-props', { spec: v.spec });
  const fields = ['', ...S.meta.columns.map((c) => c.name), V.COUNT_FIELD];
  const sel = (options, val, set) => el('select', { onchange: (e) => set(e.target.value) }, ...options.map((o) => el('option', { value: o, selected: o === (val ?? '') }, o || '—')));
  const grid = el('div.props-grid', {}, el('b', {}, 'channel'), el('b', {}, 'field'), el('b', {}, 'type'), el('b', {}, 'aggregate'), el('b', {}, 'sort'));
  for (const ch of V.CHANNELS) {
    const e = props.encoding[ch];
    grid.append(el('span', {}, ch), sel(fields, e.field, (x) => { e.field = x; }),
      sel(['quantitative', 'nominal', 'ordinal', 'temporal'], e.type, (x) => { e.type = x; }),
      sel(V.AGG_OPS, e.aggregate, (x) => { e.aggregate = x; }),
      sel(['none', 'ascending', 'descending', 'x', '-x', 'y', '-y'], e.sort, (x) => { e.sort = x; }));
  }
  const filters = el('div');
  const drawFilters = () => filters.replaceChildren(...props.filters.map((f, i) => el('div.row', {},
    sel(S.meta.columns.map((c) => c.name), f.field, (x) => { f.field = x; }), sel(V.FILTER_OPS, f.op, (x) => { f.op = x; }),
    el('input', { value: Array.isArray(f.value) ? f.value.join(', ') : f.value, oninput: (e) => { f.value = parseFilterValue(e.target.value, f, S.meta.columns); } }),
    el('button.ghost', { onclick: () => { props.filters.splice(i, 1); drawFilters(); } }, '−'))),
  el('button.ghost', { onclick: () => { props.filters.push({ field: S.meta.columns[0].name, op: '==', value: '' }); drawFilters(); } }, '+ filter'));
  drawFilters();
  box.replaceChildren(
    el('div.row', {}, 'Mark', el('div.seg', {}, ...V.MARKS.map((m) => el(`button${m === props.mark ? '.on' : ''}`, { onclick: (ev) => { props.mark = m; ev.target.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === ev.target)); } }, m)))),
    el('div.row', {}, 'Title', el('input', { value: props.title, oninput: (e) => { props.title = e.target.value; }, style: 'flex:1' }),
      'Height', el('input', { type: 'number', value: props.height, oninput: (e) => { props.height = +e.target.value; }, style: 'width:70px' })),
    grid, el('h3', { style: 'margin-top:10px' }, 'Filters'), filters,
    el('button.primary', { style: 'margin-top:10px', onclick: () => applyProps(props) }, 'Apply properties'));
}

async function applyProps(props) {
  showError('');
  try {
    // human_2 modify: r16_1 -> r16_2 ; tool_2 translate: r16_2 -> r12_3 ; tool_3 translate: -> r10_3
    const { spec } = await api('/api/p4/to-spec', { props, table: S.table });
    addVersion({ steps: current().steps, spec, source: 'properties' });
  } catch (e) { showError(e.message); }
}

/* ---------------- wiring ---------------- */
function wire() {
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== t.dataset.tab));
  }));
  document.querySelectorAll('.subtab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.subtab').forEach((x) => x.classList.toggle('active', x === t));
    for (const s of ['steps', 'props', 'spec']) $(`#sub-${s}`).classList.toggle('hidden', s !== t.dataset.sub);
    if (t.dataset.sub === 'props') renderProps().catch((e) => showError(e.message));
  }));
  $('#table-select').addEventListener('change', (e) => chooseTable(e.target.value));
  $('#upload').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { const { id } = await api('/api/tables', { filename: f.name, text: await f.text() }); await loadTables(id); } catch (err) { showError(err.message); }
    e.target.value = '';
  });
  // human_2 specify (r4) and, on later rounds, human_2 modify -> back to r4 (loop)
  $('#request-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#request').value.trim();
    if (!q) return showError('Write a request first.');
    runRound(q);
  });
  $('#request').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#request-form').requestSubmit(); });
  $('#history').addEventListener('change', (e) => { if (e.target.value !== '') { closeDetail(); showRound(S.rounds[+e.target.value]); } e.target.value = ''; });
  $('#detail-close').addEventListener('click', closeDetail);
}

(async function main() {
  V = await api('/api/vocab');
  wire();
  await loadTables();
  refreshModelBadge();
  initTraining();
})().catch((e) => showError(e.message));
