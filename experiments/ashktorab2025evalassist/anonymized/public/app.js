// System X frontend. Identifiers in comments refer to design.json (process 1 ids, process 2 ids in brackets).
const $app = document.getElementById('app');
const $tabs = document.getElementById('tabs');

const TABS = [
  { id: 'p1', title: '1 · Classify', kind: 'wb', mode: 'categorical' },
  { id: 'p2', title: '2 · Score', kind: 'wb', mode: 'numeric' },
  { id: 'p3', title: '3 · Deploy classifier', kind: 'dep', mode: 'categorical' },
  { id: 'p4', title: '4 · Deploy scorer', kind: 'dep', mode: 'numeric' },
  { id: 'p5', title: '5 · Templates', kind: 'tpl' },
];

// Pipeline steps in design order: [key, actor op, produces (P1 ids / P2 ids)]
const STEPS = [
  ['compose', 'tool compose', 'judge prompts r6 / r21'],
  ['generate', 'model generate~', 'judgments r7 / r22'],
  ['extract', 'model extract~', 'rationales r8 / r23'],
  ['evaluate', 'model evaluate', 'label scores r9 / r24'],
  ['select', 'tool select', 'first-pass labels r10 / r25'],
  ['modify', 'tool modify', 'verification prompts r11 / r26'],
  ['generate2', 'model generate~', 'verifications r12 / r27'],
  ['evaluate2', 'model evaluate', 'label scores r13 / r28'],
  ['select2', 'tool select', 'final labels r14 / r29'],
  ['agreement', 'tool evaluate', 'agreement table r15 / r30'],
];

const blankWb = (mode) => ({
  items: [], // r1 / r16
  context: { task_name: '', task_description: '' }, // r2 / r17
  spec: mode === 'categorical' // r3 / r18
    ? { name: '', criterion: '', guidelines: '', categories: [{ name: '', definition: '' }, { name: '', definition: '' }] }
    : { name: '', criterion: '', guidelines: '', scale: { min: 1, max: 5 }, anchors: [] },
  human: {}, // r4 / r19
  model: 'haiku', // r5 / r20
  phase: 'setup', steps: {}, data: null, error: null, rounds: [], viewRound: null, open: {},
});
const blankDep = () => ({ table: null, textColumn: '', compiled: null, result: null, busy: false, error: null });

let S = load() ?? { tab: 'p1', wb: { categorical: blankWb('categorical'), numeric: blankWb('numeric') }, dep: { categorical: blankDep(), numeric: blankDep() }, tpl: { list: null, selected: null, extracted: null } };
for (const m of ['categorical', 'numeric']) { if (S.wb[m].phase === 'running') { S.wb[m].phase = 'setup'; S.wb[m].error = 'The previous run was interrupted.'; } S.dep[m].busy = false; }

function load() { try { return JSON.parse(localStorage.getItem('systemx')); } catch { return null; } }
function save() { localStorage.setItem('systemx', JSON.stringify(S)); }

async function api(url, body) {
  const res = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || res.statusText);
  return out;
}

// ---------- tiny DOM helper ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const field = (labelText, input) => [h('label', {}, labelText), input];
// Text inputs write to state without re-rendering, so focus is kept.
const text = (obj, key, props = {}) => h(props.multiline ? 'textarea' : 'input', { type: 'text', value: obj[key] ?? '', oninput: (e) => { obj[key] = e.target.value; save(); }, ...props, multiline: null });
const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
const num = (v) => (v == null ? '–' : String(v));

function render() {
  $tabs.replaceChildren(...TABS.map((t) => h('button', { class: S.tab === t.id ? 'active' : '', onclick: () => { S.tab = t.id; save(); render(); } }, t.title)));
  const t = TABS.find((x) => x.id === S.tab);
  if (t.kind === 'wb') $app.replaceChildren(renderWorkbench(t.mode));
  else if (t.kind === 'dep') $app.replaceChildren(renderDeploy(t.mode));
  else $app.replaceChildren(renderTemplates());
}

// =====================================================================
// Processes 1 & 2 — workbench
// =====================================================================
function renderWorkbench(mode) {
  const wb = S.wb[mode];
  const locked = wb.phase !== 'setup';
  return h('div', { class: 'cols' },
    h('div', {}, renderSetup(mode, wb, locked), renderItems(mode, wb, locked)),
    h('div', {}, renderRun(mode, wb), renderResults(mode, wb), renderRounds(mode, wb)));
}

// [human specify] -> r2 + r3  and  [human select] -> r5
function renderSetup(mode, wb, locked) {
  const spec = wb.spec, dis = locked || null;
  const labelEditor = mode === 'categorical'
    ? [h('label', {}, 'Categories (label space)'),
        spec.categories.map((c, i) => h('div', { class: 'row', style: 'margin-bottom:4px' },
          h('input', { type: 'text', placeholder: 'name', value: c.name, disabled: dis, style: 'flex:0 0 32%', oninput: (e) => { c.name = e.target.value; save(); }, onchange: () => render() }),
          h('input', { type: 'text', placeholder: 'definition', value: c.definition, disabled: dis, oninput: (e) => { c.definition = e.target.value; save(); } }),
          h('button', { class: 'btn small fixed', disabled: dis || spec.categories.length <= 2, onclick: () => { spec.categories.splice(i, 1); save(); render(); } }, '×'))),
        h('button', { class: 'btn small', disabled: dis, onclick: () => { spec.categories.push({ name: '', definition: '' }); save(); render(); } }, '+ category')]
    : [h('div', { class: 'row' },
        h('div', {}, field('Scale min', h('input', { type: 'number', value: spec.scale.min, disabled: dis, onchange: (e) => { spec.scale.min = parseInt(e.target.value, 10); save(); render(); } }))),
        h('div', {}, field('Scale max', h('input', { type: 'number', value: spec.scale.max, disabled: dis, onchange: (e) => { spec.scale.max = parseInt(e.target.value, 10); save(); render(); } })))),
       h('label', {}, 'Anchors (optional)'),
       spec.anchors.map((a, i) => h('div', { class: 'row', style: 'margin-bottom:4px' },
         h('input', { type: 'number', value: a.value, disabled: dis, style: 'flex:0 0 70px', onchange: (e) => { a.value = parseInt(e.target.value, 10); save(); } }),
         h('input', { type: 'text', value: a.description, placeholder: 'what this score means', disabled: dis, oninput: (e) => { a.description = e.target.value; save(); } }),
         h('button', { class: 'btn small fixed', disabled: dis, onclick: () => { spec.anchors.splice(i, 1); save(); render(); } }, '×'))),
       h('button', { class: 'btn small', disabled: dis, onclick: () => { spec.anchors.push({ value: spec.scale.min, description: '' }); save(); render(); } }, '+ anchor')];

  return h('section', { class: 'panel' },
    h('h2', {}, 'Task & evaluator', h('small', {}, mode === 'categorical' ? 'r2 · r3' : 'r17 · r18')),
    field('Task name', text(wb.context, 'task_name', { disabled: dis, placeholder: 'e.g. Customer support triage' })),
    field('What are these texts?', text(wb.context, 'task_description', { disabled: dis, multiline: true, placeholder: 'Where the texts come from, what they are for' })),
    h('hr', { style: 'border:none;border-top:1px solid var(--line);margin:12px 0 4px' }),
    field('Evaluator name', text(spec, 'name', { disabled: dis, placeholder: 'e.g. Toxicity' })),
    field('Criterion', text(spec, 'criterion', { disabled: dis, multiline: true, placeholder: 'The question the judge must answer for each text' })),
    labelEditor,
    field('Guidelines (optional)', text(spec, 'guidelines', { disabled: dis, multiline: true, placeholder: 'Edge cases, tie-breaking rules' })),
    h('label', {}, `Judge model ${mode === 'categorical' ? '(r5)' : '(r20)'}`),
    h('div', { class: 'seg' }, ['haiku', 'sonnet', 'opus'].map((m) => h('button', { class: wb.model === m ? 'on' : '', disabled: dis, onclick: () => { wb.model = m; save(); render(); } }, m))));
}

function labelOptions(mode, wb) {
  if (mode === 'categorical') return wb.spec.categories.map((c) => c.name.trim()).filter(Boolean);
  const out = []; const { min, max } = wb.spec.scale;
  if (Number.isInteger(min) && Number.isInteger(max) && max > min && max - min <= 10) for (let v = min; v <= max; v++) out.push(v);
  return out;
}

// r1 / r16 collection, with [human assign] -> r4 / r19 inline on every item
function renderItems(mode, wb, locked) {
  const opts = labelOptions(mode, wb), dis = locked || null;
  const draft = { text: '' };
  const add = () => {
    const lines = draft.text.split('\n').map((s) => s.trim()).filter(Boolean);
    let n = wb.items.length;
    for (const t of lines) { while (wb.items.some((x) => x.id === `t${n + 1}`)) n++; wb.items.push({ id: `t${++n}`, text: t }); }
    save(); render();
  };
  const nLabelled = wb.items.filter((it) => wb.human[it.id] !== undefined && wb.human[it.id] !== '').length;
  return h('section', { class: 'panel' },
    h('h2', {}, `Example texts & your labels`, h('small', {}, `${wb.items.length} texts · ${nLabelled} labelled · ${mode === 'categorical' ? 'r1 · r4' : 'r16 · r19'}`)),
    !locked && h('div', {},
      h('textarea', { placeholder: 'Paste texts to judge, one per line', oninput: (e) => (draft.text = e.target.value) }),
      h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { class: 'btn fixed', onclick: add }, 'Add texts'),
        h('span', { class: 'muted' }, 'Assign your own label to each text; the judge never sees it.'))),
    wb.items.map((it) => h('div', { class: 'item' },
      h('div', { class: 'row' }, h('span', { class: 'id' }, it.id), !locked && h('button', { class: 'btn small fixed', onclick: () => { wb.items = wb.items.filter((x) => x !== it); delete wb.human[it.id]; save(); render(); } }, 'remove')),
      h('div', { class: 'text' }, it.text),
      opts.length ? h('div', { class: 'seg small' }, opts.map((o) => {
        const on = String(wb.human[it.id]) === String(o);
        return h('button', { class: on ? 'on' : '', disabled: dis, onclick: () => { if (on) delete wb.human[it.id]; else wb.human[it.id] = o; save(); render(); } }, String(o));
      })) : h('span', { class: 'muted' }, mode === 'categorical' ? 'Name the categories to label this text.' : 'Set a valid scale to label this text.'))));
}

// Runs the design's transformations in order; each '~' step shows a loading state.
async function runPipeline(mode) {
  const wb = S.wb[mode];
  const humanLabels = Object.fromEntries(Object.entries(wb.human).filter(([id]) => wb.items.some((x) => x.id === id)));
  wb.phase = 'running'; wb.error = null; wb.steps = {}; wb.open = {}; wb.viewRound = null;
  const d = (wb.data = {});
  const snapshot = structuredClone({ items: wb.items, context: wb.context, spec: wb.spec, human: humanLabels, model: wb.model });
  save(); render();
  const step = async (key, fn) => {
    wb.steps[key] = 'running'; render();
    try { await fn(); wb.steps[key] = 'done'; save(); render(); }
    catch (e) { wb.steps[key] = 'error'; throw e; }
  };
  try {
    const base = { mode, items: wb.items, context: wb.context, spec: wb.spec, model: wb.model };
    await step('compose', async () => { const r = await api('/api/step/compose', base); d.prompts = r.prompts; d.labels = r.labels; });
    await step('generate', async () => { d.judgments = (await api('/api/step/generate', { prompts: d.prompts })).judgments; });
    await step('extract', async () => { d.rationales = (await api('/api/step/extract', { judgments: d.judgments, model: wb.model })).rationales; });
    await step('evaluate', async () => { d.scores = (await api('/api/step/evaluate', { judgments: d.judgments, labels: d.labels, model: wb.model })).scores; });
    await step('select', async () => { d.prelim = (await api('/api/step/select', { scores: d.scores })).labels; });
    await step('modify', async () => { d.verifyPrompts = (await api('/api/step/modify', { prompts: d.prompts, rationales: d.rationales, prelim: d.prelim })).prompts; });
    await step('generate2', async () => { d.verifications = (await api('/api/step/generate', { prompts: d.verifyPrompts })).judgments; });
    await step('evaluate2', async () => { d.finalScores = (await api('/api/step/evaluate', { judgments: d.verifications, labels: d.labels, model: wb.model })).scores; });
    await step('select2', async () => { d.final = (await api('/api/step/select', { scores: d.finalScores })).labels; });
    await step('agreement', async () => {
      d.table = (await api('/api/step/agreement', { mode, items: wb.items, humanLabels, prelim: d.prelim, final: d.final, rationales: d.rationales, labels: d.labels })).table;
    });
    wb.rounds.push({ n: wb.rounds.length + 1, at: new Date().toISOString(), ...snapshot, data: d });
    wb.phase = 'review';
  } catch (e) {
    wb.error = e.message; wb.phase = 'setup';
  }
  save(); render();
}

function renderRun(mode, wb) {
  const running = wb.phase === 'running';
  const actions = wb.phase === 'review'
    ? [h('button', { class: 'btn primary', onclick: () => { wb.phase = 'setup'; save(); render(); } }, 'Refine & run again'),
       h('span', { class: 'muted' }, 'Edit the task, evaluator, labels or texts, then run a new round. Earlier rounds are kept below.')]
    : [h('button', { class: 'btn primary', disabled: running || null, onclick: () => runPipeline(mode) }, running ? 'Running…' : wb.rounds.length ? `Run round ${wb.rounds.length + 1}` : 'Run judge'),
       h('span', { class: 'muted' }, running ? 'Each model step makes one CLI call per batch of 6 texts.' : '')];
  return h('section', { class: 'panel' },
    h('h2', {}, 'Judge pipeline', h('small', {}, wb.phase)),
    h('div', { class: 'row', style: 'margin-bottom:10px' }, actions.map((a) => (a.classList?.contains('btn') ? (a.classList.add('fixed'), a) : a))),
    wb.error && h('div', { class: 'error-box' }, wb.error),
    h('ol', { class: 'steps' }, STEPS.map(([k, actor, what]) => h('li', { class: wb.steps[k] ?? '' }, h('span', { class: 'dot' }), h('span', { class: 'actor' }, `[${actor}]`), h('span', {}, what)))));
}

function scoreBars(scores) {
  if (!scores) return null;
  return h('div', { class: 'bars' }, Object.entries(scores).map(([l, v]) => [h('span', {}, l), h('div', {}, h('div', { class: 'bar', style: `width:${Math.max(2, v * 100)}%` })), h('span', {}, pct(v))]));
}

// r15 / r30 shown together with r8, r10, r14 (and r7, r9, r12, r13 on expand)
function renderResults(mode, wb) {
  const round = wb.viewRound != null ? wb.rounds[wb.viewRound] : (wb.data?.table ? { n: wb.rounds.length, data: wb.data } : null);
  const d = round?.data;
  if (!d?.table) return null;
  const t = d.table, m = t.metrics;
  const find = (arr, id) => arr?.find((x) => x.itemId === id);
  const metric = (label, v) => h('div', { class: 'metric' }, h('b', {}, v), h('span', {}, label));
  const metricsRow = h('div', { class: 'metrics' },
    metric('agreement (final)', pct(m.accuracy)), metric('agreement (first pass)', pct(m.first_pass_accuracy)),
    mode === 'categorical' ? metric("Cohen's κ", num(m.cohen_kappa)) : [metric('mean abs. error', num(m.mae)), metric('within ±1', pct(m.within_one)), metric('Pearson r', num(m.pearson_r))],
    metric('labelled / total', `${m.n_labelled}/${m.n_items}`), metric('changed by verification', m.changed_by_verification));
  const confusion = m.confusion && h('table', { class: 'confusion', style: 'width:auto;margin-bottom:10px' },
    h('tr', {}, h('th', {}, 'human ↓ / judge →'), m.confusion.labels.map((l) => h('th', {}, l))),
    m.confusion.labels.map((l, i) => h('tr', {}, h('th', {}, l), m.confusion.matrix[i].map((c, j) => h('td', { style: c && i !== j ? 'color:var(--bad);font-weight:600' : '' }, c)))));
  return h('section', { class: 'panel' },
    h('h2', {}, `Agreement — round ${round.n}`, h('small', {}, mode === 'categorical' ? 'r15' : 'r30')),
    metricsRow, confusion,
    h('div', { class: 'scroll' }, h('table', {},
      h('tr', {}, ['id', 'text', 'you', 'first pass', 'judge', 'conf.', 'rationale'].map((c) => h('th', {}, c))),
      t.rows.map((r) => [
        h('tr', { class: `clickable agree-${r.agree}`, onclick: () => { wb.open[r.id] = !wb.open[r.id]; save(); render(); } },
          h('td', { class: 'id' }, r.id), h('td', {}, r.text.length > 90 ? r.text.slice(0, 90) + '…' : r.text),
          h('td', {}, r.human ?? h('span', { class: 'muted' }, '—')),
          h('td', {}, String(r.first_pass)),
          h('td', {}, h('span', { class: `pill ${r.agree === true ? 'ok' : r.agree === false ? 'bad' : ''}` }, String(r.judge)), r.changed ? h('span', { class: 'muted', title: 'changed by verification' }, ' ↺') : null),
          h('td', {}, pct(r.confidence)), h('td', { class: 'muted' }, r.rationale)),
        wb.open[r.id] && h('tr', {}, h('td', { colspan: 7 }, h('div', { class: 'detail' },
          h('div', {}, h('h4', {}, 'First-pass judgment (r7)'), h('div', { class: 'judgment' }, find(d.judgments, r.id)?.text),
            h('h4', { style: 'margin-top:8px' }, 'Label scores (r9)'), scoreBars(find(d.scores, r.id)?.scores)),
          h('div', {}, h('h4', {}, 'Verification (r12)'), h('div', { class: 'judgment' }, find(d.verifications, r.id)?.text),
            h('h4', { style: 'margin-top:8px' }, 'Label scores (r13)'), scoreBars(find(d.finalScores, r.id)?.scores))))),
      ]))));
}

function renderRounds(mode, wb) {
  if (!wb.rounds.length) return null;
  return h('section', { class: 'panel' },
    h('h2', {}, 'Rounds', h('small', {}, 'click to view; the latest round is shown by default')),
    h('table', {},
      h('tr', {}, ['#', 'evaluator', 'model', 'texts', 'agreement', mode === 'categorical' ? 'κ' : 'MAE', ''].map((c) => h('th', {}, c))),
      wb.rounds.map((r, i) => h('tr', { class: 'clickable', style: (wb.viewRound ?? wb.rounds.length - 1) === i ? 'background:#f1f4ff' : '', onclick: () => { wb.viewRound = i === wb.rounds.length - 1 ? null : i; wb.open = {}; save(); render(); } },
        h('td', {}, r.n), h('td', {}, `${r.spec.name || '(unnamed)'} — ${r.spec.criterion.slice(0, 60)}`), h('td', {}, r.model), h('td', {}, r.items.length),
        h('td', {}, pct(r.data.table.metrics.accuracy)), h('td', {}, num(mode === 'categorical' ? r.data.table.metrics.cohen_kappa : r.data.table.metrics.mae)),
        h('td', {}, wb.phase === 'setup' && h('button', { class: 'btn small', title: 'Restore this round\'s setup', onclick: (e) => { e.stopPropagation(); Object.assign(wb, structuredClone({ items: r.items, context: r.context, spec: r.spec, human: r.human, model: r.model })); save(); render(); } }, 'restore'))))));
}

// =====================================================================
// Processes 3 & 4 — deploy: r3 + r31 -[tool translate]-> r32 -[tool execute]-> r33
// =====================================================================
function renderDeploy(mode) {
  const dep = S.dep[mode], wb = S.wb[mode];
  const ids = mode === 'categorical' ? { spec: 'r3', table: 'r31', compiled: 'r32', out: 'r33' } : { spec: 'r18', table: 'r34', compiled: 'r35', out: 'r36' };
  const spec = wb.spec;
  const busy = dep.busy || null;
  const act = async (fn) => { dep.busy = true; dep.error = null; render(); try { await fn(); } catch (e) { dep.error = e.message; } dep.busy = false; save(); render(); };

  const loadCsv = (textValue) => act(async () => {
    dep.table = (await api('/api/csv', { text: textValue })).table;
    dep.textColumn = dep.table.columns.find((c) => /text|comment|message|content|body/i.test(c)) ?? dep.table.columns[0];
    dep.compiled = null; dep.result = null;
  });
  const specSummary = mode === 'categorical'
    ? spec.categories.map((c) => c.name).filter(Boolean).join(' · ')
    : `${spec.scale.min}–${spec.scale.max}`;
  const download = () => {
    const blob = new Blob([toCsv(dep.result)], { type: 'text/csv' });
    h('a', { href: URL.createObjectURL(blob), download: `${dep.compiled.output_columns.label.replace(/_label$/, '')}_results.csv` }).click();
  };

  return h('div', { class: 'cols' },
    h('div', {},
      h('section', { class: 'panel' },
        h('h2', {}, `Evaluator from workbench ${mode === 'categorical' ? '1' : '2'}`, h('small', {}, ids.spec)),
        spec.criterion ? [h('div', {}, h('b', {}, spec.name || '(unnamed)'), ' — ', spec.criterion), h('div', { class: 'muted' }, specSummary),
          h('div', { class: 'muted', style: 'margin-top:6px' }, `${wb.rounds.length} round(s) tested; last agreement ${pct(wb.rounds.at(-1)?.data.table.metrics.accuracy)}`)]
          : h('div', { class: 'muted' }, 'Define an evaluator in the workbench first.'),
        h('button', { class: 'btn small', style: 'margin-top:8px', onclick: () => { S.tab = mode === 'categorical' ? 'p1' : 'p2'; render(); } }, 'Edit in workbench')),
      h('section', { class: 'panel' },
        h('h2', {}, 'Table to evaluate', h('small', {}, ids.table)),
        h('input', { type: 'file', accept: '.csv,text/csv', disabled: busy, onchange: async (e) => { const f = e.target.files[0]; if (f) loadCsv(await f.text()); } }),
        h('details', {}, h('summary', { class: 'muted' }, 'or paste CSV'), (() => { const ta = h('textarea', { rows: 5 }); return [ta, h('button', { class: 'btn small', onclick: () => loadCsv(ta.value) }, 'Load')]; })()),
        dep.table && [
          h('p', { class: 'muted' }, `${dep.table.rows.length} rows · ${dep.table.columns.length} columns${dep.table.rows.length > 200 ? ' · first 200 rows will be evaluated' : ''}`),
          field('Column containing the text', h('select', { disabled: busy, onchange: (e) => { dep.textColumn = e.target.value; dep.compiled = null; dep.result = null; save(); render(); } },
            dep.table.columns.map((c) => h('option', { value: c, selected: c === dep.textColumn || null }, c)))),
          h('div', { class: 'scroll', style: 'max-height:220px;margin-top:8px' }, tableView(dep.table.columns, dep.table.rows.slice(0, 8))),
        ]),
      h('section', { class: 'panel' },
        h('h2', {}, 'Compiled evaluator', h('small', {}, `[tool translate] → ${ids.compiled}`)),
        h('button', { class: 'btn', disabled: busy || !dep.table || !spec.criterion || null, onclick: () => act(async () => { dep.compiled = (await api('/api/translate', { mode, spec, table: dep.table, textColumn: dep.textColumn })).compiled; dep.result = null; }) }, 'Translate'),
        dep.compiled && h('pre', { class: 'code' }, JSON.stringify(dep.compiled, null, 2)))),
    h('div', {},
      h('section', { class: 'panel' },
        h('h2', {}, 'Results', h('small', {}, `[tool execute] → ${ids.out}`)),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary fixed', disabled: busy || !dep.compiled || null, onclick: () => act(async () => { dep.result = (await api('/api/execute', { compiled: dep.compiled, table: dep.table })).result; }) }, dep.busy ? 'Working…' : 'Execute'),
          dep.result && h('button', { class: 'btn fixed', onclick: download }, 'Download CSV'),
          h('span', {})),
        dep.error && h('div', { class: 'error-box' }, dep.error),
        dep.result && [
          h('div', { class: 'metrics', style: 'margin-top:10px' }, Object.entries(dep.result.summary).map(([l, c]) => h('div', { class: 'metric' }, h('b', {}, c), h('span', {}, l)))),
          h('div', { class: 'scroll' }, tableView(dep.result.columns, dep.result.rows)),
        ])));
}

function tableView(columns, rows) {
  return h('table', {}, h('tr', {}, columns.map((c) => h('th', {}, c))), rows.map((r) => h('tr', {}, columns.map((c) => h('td', {}, String(r[c] ?? ''))))));
}
function toCsv({ columns, rows }) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [columns.map(esc).join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\n');
}

// =====================================================================
// Process 5 — templates: r37* -[human select]-> r38 -[tool extract]-> r39 + r40*
// =====================================================================
function renderTemplates() {
  const tp = S.tpl;
  if (!tp.list) { api('/api/templates').then((r) => { tp.list = r.templates; save(); render(); }).catch((e) => { tp.error = e.message; render(); }); }
  const choose = async (t) => { tp.selected = t.id; tp.extracted = null; render(); tp.extracted = await api('/api/templates/extract', { id: t.id }); save(); render(); };
  const ex = tp.extracted;
  const open = () => {
    const mode = ex.mode, wb = S.wb[mode];
    if ((wb.items.length || wb.spec.criterion) && !confirm('Replace the evaluator and texts in the workbench?')) return;
    wb.spec = structuredClone(ex.spec); wb.items = structuredClone(ex.items); wb.human = {}; wb.phase = 'setup';
    S.tab = mode === 'categorical' ? 'p1' : 'p2'; save(); render();
  };
  return h('div', {},
    h('section', { class: 'panel' },
      h('h2', {}, 'Evaluator templates', h('small', {}, 'r37 · pick one (r38)')),
      tp.error && h('div', { class: 'error-box' }, tp.error),
      h('div', { class: 'cards' }, (tp.list ?? []).map((t) => h('div', { class: `card ${tp.selected === t.id ? 'on' : ''}`, onclick: () => choose(t) },
        h('h3', {}, t.title), h('div', { class: 'muted' }, t.mode === 'categorical' ? 'classification' : 'numeric score', ` · ${t.n_examples} examples`), h('p', {}, t.summary))))),
    ex && h('div', { class: 'cols' },
      h('section', { class: 'panel' },
        h('h2', {}, 'Extracted evaluator', h('small', {}, '[tool extract] → r39')),
        h('div', {}, h('b', {}, ex.spec.name), ' — ', ex.spec.criterion),
        ex.mode === 'categorical'
          ? h('ul', {}, ex.spec.categories.map((c) => h('li', {}, h('b', {}, c.name), `: ${c.definition}`)))
          : [h('p', {}, `Scale ${ex.spec.scale.min}–${ex.spec.scale.max}`), h('ul', {}, ex.spec.anchors.map((a) => h('li', {}, h('b', {}, a.value), `: ${a.description}`)))],
        ex.spec.guidelines && h('p', { class: 'muted' }, ex.spec.guidelines),
        h('button', { class: 'btn primary', onclick: open }, `Open in ${ex.mode === 'categorical' ? 'Classify' : 'Score'} workbench`)),
      h('section', { class: 'panel' },
        h('h2', {}, 'Example texts', h('small', {}, 'r40')),
        ex.items.map((it) => h('div', { class: 'item' }, h('span', { class: 'id' }, it.id), h('div', { class: 'text' }, it.text))))));
}

render();
