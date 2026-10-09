// System X frontend. Names follow the design identifiers (direct_*, pairwise_*, example_*, bulk_*).
import { criteriaToJson } from './criteria-json.js';

const STORE_KEY = 'systemx.workspace.v1';
const app = document.getElementById('app');

// ---------------------------------------------------------------- state
const blankDirect = () => ({
  responses: [''],                                   // direct_responses_1*
  context: [{ key: '', value: '' }],                 // direct_context_1
  criteria: { name: '', description: '', options: [{ name: '', description: '' }, { name: '', description: '' }] }, // direct_criteria_1
  expected: [null],                                  // direct_expected_1*
  evaluator: 'haiku',                                // direct_evaluator_1
  runs: [],                                          // direct_results_1, one per round (kept for comparison)
  viewRun: -1,
});
const blankPairwise = () => ({
  responses: ['', ''],                               // pairwise_responses_1*
  context: [{ key: '', value: '' }],                 // pairwise_context_1
  criteria: { name: '', description: '' },           // pairwise_criteria_1
  expectedRanks: [null, null],                       // pairwise_expected_ranks_1*
  evaluator: 'haiku',                                // pairwise_evaluator_1
  runs: [],                                          // pairwise_results_1 per round
  viewRun: -1,
});
const blankBulk = () => ({ csv: '', filename: '', result: null, error: '', running: false, progress: '' });

let state = load();
const ui = { direct: { running: false, progress: null, error: '' }, pairwise: { running: false, progress: null, error: '' } };
let EVALUATORS = { haiku: 'Claude Haiku', sonnet: 'Claude Sonnet', opus: 'Claude Opus' };
let CATALOG = []; // example_cases_1*

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.direct && s.pairwise) return { tab: 'direct', bulk: { direct: blankBulk(), pairwise: blankBulk() }, ...s };
  } catch {}
  return { tab: 'direct', direct: blankDirect(), pairwise: blankPairwise(), bulk: { direct: blankBulk(), pairwise: blankBulk() } };
}
function save() {
  const { bulk, ...rest } = state; // bulk datasets are not persisted (can be large)
  localStorage.setItem(STORE_KEY, JSON.stringify(rest));
}

const contextObject = (pairs) => Object.fromEntries(pairs.filter((p) => p.key.trim()).map((p) => [p.key.trim(), p.value]));
const optionNames = () => state.direct.criteria.options.map((o) => o.name.trim()).filter(Boolean);
function setupOf(mode) {
  const m = state[mode];
  const base = { responses: m.responses, context: contextObject(m.context), criteria: m.criteria, evaluator: m.evaluator };
  return mode === 'direct' ? { ...base, expected: m.expected } : { ...base, expectedRanks: m.expectedRanks.map((r) => (r === '' || r == null ? null : Number(r))) };
}
const setupKey = (mode) => JSON.stringify(setupOf(mode));

// ---------------------------------------------------------------- DOM helper
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const bar = (x, color) => h('div', { class: 'bar' }, h('div', { style: `width:${Math.round((x || 0) * 100)}%;${color ? `background:${color}` : ''}` }));
function rerender() { save(); render(); }

// ---------------------------------------------------------------- shared setup widgets
function catalogPanel(mode) {
  const cases = CATALOG.filter((c) => c.mode === mode);
  const sel = h('select', {}, h('option', { value: '' }, 'Choose a test case…'), cases.map((c) => h('option', { value: c.id }, c.title)));
  return h('div', { class: 'panel' },
    h('h2', {}, 'Example catalog'),
    h('div', { class: 'row' }, sel,
      h('button', { class: 'btn fixed', onclick: () => {
        // [human select] example_cases_1* -> selected_example_1
        const selected = cases.find((c) => c.id === sel.value);
        if (selected) loadExample(mode, selected);
      } }, 'Load')),
    h('p', { class: 'hint' }, 'Loads the test case’s criterion and example responses, replacing the current ones.'));
}

/** [tool extract]: selected_example_1 -> example_criteria_1 + example_responses_1* */
export function extractExample(selected) {
  return { criteria: JSON.parse(JSON.stringify(selected.criteria)), responses: [...selected.responses] };
}
function loadExample(mode, selected) {
  const { criteria, responses } = extractExample(selected);
  const m = state[mode];
  m.criteria = mode === 'direct' ? { name: criteria.name, description: criteria.description, options: criteria.options } : { name: criteria.name, description: criteria.description };
  m.responses = responses;
  if (mode === 'direct') m.expected = responses.map(() => null);
  else m.expectedRanks = responses.map(() => null);
  rerender();
}

function contextPanel(mode) {
  const m = state[mode];
  return h('div', { class: 'panel' },
    h('h2', {}, 'Task context (optional)', h('button', { class: 'link', onclick: () => { m.context.push({ key: '', value: '' }); rerender(); } }, '+ field')),
    m.context.map((p, i) => h('div', { class: 'row', style: 'margin-bottom:6px' },
      h('input', { class: 'fixed', style: 'width:130px', placeholder: 'name, e.g. question', value: p.key, oninput: (e) => { p.key = e.target.value; save(); } }),
      h('textarea', { rows: 1, placeholder: 'value', value: p.value, oninput: (e) => { p.value = e.target.value; save(); } }),
      h('button', { class: 'x fixed', title: 'Remove', onclick: () => { m.context.splice(i, 1); rerender(); } }, '×'))));
}

function evaluatorPanel(mode) {
  const m = state[mode];
  // [human select] -> *_evaluator_1
  return h('div', { class: 'panel' },
    h('h2', {}, 'Evaluator'),
    h('div', { class: 'seg' }, Object.entries(EVALUATORS).map(([id, label]) =>
      h('button', { class: m.evaluator === id ? 'on' : '', onclick: () => { m.evaluator = id; rerender(); } }, label))),
    runControls(mode));
}

function runControls(mode) {
  const m = state[mode], u = ui[mode];
  const changed = m.runs.length && setupKey(mode) !== m.runs[m.runs.length - 1].setupKey;
  return h('div', {},
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', disabled: u.running, onclick: () => run(mode) },
        u.running ? 'Evaluating…' : m.runs.length ? (changed ? 'Re-run with changes' : 'Run again') : 'Run evaluation')),
    u.error ? h('div', { class: 'error' }, u.error) : null,
    u.running && u.progress ? progressView(u.progress) : null);
}
function progressView(p) {
  return h('div', { class: 'progress', 'data-progress': '1' }, `${p.step}${p.total ? ` (${p.done}/${p.total})` : ''}${p.message ? ` — ${p.message}` : ''}`, p.total ? bar(p.done / p.total) : null);
}

// ---------------------------------------------------------------- process 1: direct setup
function directSetup() {
  const d = state.direct, names = optionNames();
  const crit = d.criteria;
  return h('div', { class: 'col' },
    catalogPanel('direct'),
    // [human specify] direct_criteria_1
    h('div', { class: 'panel' },
      h('h2', {}, 'Rubric criterion'),
      h('label', {}, 'Name'),
      h('input', { value: crit.name, placeholder: 'e.g. Conciseness', oninput: (e) => { crit.name = e.target.value; save(); } }),
      h('label', {}, 'Description — the question the judge answers'),
      h('textarea', { rows: 2, value: crit.description, placeholder: 'e.g. Is the response short and to the point?', oninput: (e) => { crit.description = e.target.value; save(); } }),
      h('label', {}, 'Answer options'),
      crit.options.map((o, i) => h('div', { class: 'row', style: 'margin-bottom:6px' },
        h('input', { class: 'fixed', style: 'width:130px', placeholder: `Option ${i + 1}`, value: o.name, oninput: (e) => { o.name = e.target.value; save(); }, onchange: rerender }),
        h('input', { placeholder: 'What this option means', value: o.description, oninput: (e) => { o.description = e.target.value; save(); } }),
        h('button', { class: 'x fixed', title: 'Remove option', disabled: crit.options.length <= 2, onclick: () => { crit.options.splice(i, 1); rerender(); } }, '×'))),
      h('button', { class: 'link', onclick: () => { crit.options.push({ name: '', description: '' }); rerender(); } }, '+ option')),
    contextPanel('direct'),
    // [human specify] direct_responses_1*  + [human assign] direct_expected_1*
    h('div', { class: 'panel' },
      h('h2', {}, `Responses to rate (${d.responses.length})`, h('button', { class: 'link', onclick: () => { d.responses.push(''); d.expected.push(null); rerender(); } }, '+ response')),
      d.responses.map((r, i) => h('div', { class: 'item' },
        h('div', { class: 'item-head' }, `Response ${i + 1}`,
          h('span', {}, 'Expected: ',
            h('select', { onchange: (e) => { d.expected[i] = e.target.value || null; rerender(); } },
              h('option', { value: '' }, '—'),
              names.map((n) => h('option', { value: n, selected: d.expected[i] === n }, n)))),
          h('button', { class: 'x', title: 'Remove', onclick: () => { d.responses.splice(i, 1); d.expected.splice(i, 1); rerender(); } }, '×')),
        h('textarea', { rows: 3, value: r, placeholder: 'Paste an existing model output…', oninput: (e) => { d.responses[i] = e.target.value; save(); } })))),
    evaluatorPanel('direct'));
}

// ---------------------------------------------------------------- process 2: pairwise setup
function pairwiseSetup() {
  const p = state.pairwise, crit = p.criteria;
  return h('div', { class: 'col' },
    catalogPanel('pairwise'),
    h('div', { class: 'panel' },
      h('h2', {}, 'Comparison criterion'),
      h('label', {}, 'Name'),
      h('input', { value: crit.name, placeholder: 'e.g. Helpfulness', oninput: (e) => { crit.name = e.target.value; save(); } }),
      h('label', {}, 'Description — what makes one response better'),
      h('textarea', { rows: 3, value: crit.description, placeholder: 'e.g. Which response better answers the question with concrete steps?', oninput: (e) => { crit.description = e.target.value; save(); } })),
    contextPanel('pairwise'),
    h('div', { class: 'panel' },
      h('h2', {}, `Responses to compare (${p.responses.length})`, h('button', { class: 'link', onclick: () => { p.responses.push(''); p.expectedRanks.push(null); rerender(); } }, '+ response')),
      h('p', { class: 'hint' }, 'Every pair is compared in both orders. Expected rank: 1 = best (optional).'),
      p.responses.map((r, i) => h('div', { class: 'item' },
        h('div', { class: 'item-head' }, `Response ${i + 1}`,
          h('span', {}, 'Expected rank: ',
            h('input', { type: 'number', min: 1, max: p.responses.length, style: 'width:56px', value: p.expectedRanks[i] ?? '', onchange: (e) => { p.expectedRanks[i] = e.target.value === '' ? null : Number(e.target.value); rerender(); } })),
          h('button', { class: 'x', title: 'Remove', onclick: () => { p.responses.splice(i, 1); p.expectedRanks.splice(i, 1); rerender(); } }, '×')),
        h('textarea', { rows: 3, value: r, placeholder: 'Paste an existing model output…', oninput: (e) => { p.responses[i] = e.target.value; save(); } })))),
    evaluatorPanel('pairwise'));
}

// ---------------------------------------------------------------- running (tool compose … tool evaluate on the server)
async function streamPost(url, body, onEvent) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', result;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const ev = JSON.parse(buf.slice(0, nl)); buf = buf.slice(nl + 1);
      if (ev.type === 'error') throw new Error(ev.error);
      if (ev.type === 'result') result = ev.result; else onEvent(ev);
    }
  }
  if (!result) throw new Error('No result received');
  return result;
}

async function run(mode) {
  const u = ui[mode], m = state[mode];
  u.running = true; u.error = ''; u.progress = { step: 'Starting' }; render();
  const key = setupKey(mode);
  try {
    const result = await streamPost(`/api/${mode}/run`, setupOf(mode), (p) => { u.progress = p; updateProgress(); });
    result.setupKey = key;
    result.round = m.runs.length + 1;
    m.runs.push(result);
    m.viewRun = m.runs.length - 1;
  } catch (e) {
    u.error = e.message;
  }
  u.running = false;
  rerender();
}

// ---------------------------------------------------------------- results views
function historyBar(mode) {
  const m = state[mode];
  if (m.runs.length < 2) return null;
  return h('div', { style: 'margin-bottom:12px' },
    h('label', {}, 'Rounds (earlier rounds kept for comparison)'),
    h('div', { class: 'history' }, m.runs.map((r, i) =>
      h('button', { class: i === m.viewRun ? 'on' : '', onclick: () => { m.viewRun = i; rerender(); } },
        `#${r.round} · ${EVALUATORS[r.evaluator]?.split(' ')[1] || r.evaluator} · ${summaryLabel(r)}`))));
}
const summaryLabel = (r) => r.mode === 'direct'
  ? (r.summary.agreement_rate != null ? `${pct(r.summary.agreement_rate)} agree` : `${r.summary.positional_bias_count} bias`)
  : (r.summary.pair_agreement_rate != null ? `${pct(r.summary.pair_agreement_rate)} agree` : `${r.summary.order_sensitive_count} sensitive`);

function resultsHeader(mode, r) {
  const m = state[mode];
  const stale = r.setupKey !== setupKey(mode);
  return [
    historyBar(mode),
    stale ? h('div', { class: 'dirty' }, `Showing round #${r.round}. The setup has changed since — re-run to evaluate the current criterion and settings.`) : null,
    h('div', { class: 'hint', style: 'margin-bottom:8px' }, `Round #${r.round} · criterion “${r.criteria.name}” · evaluator ${EVALUATORS[r.evaluator] || r.evaluator} · ${new Date(r.created_at).toLocaleTimeString()}`),
  ];
}

const expanded = new Set();
function directResults() {
  const d = state.direct, r = d.runs[d.viewRun];
  if (!r) return h('div', { class: 'panel' }, h('div', { class: 'empty' }, ui.direct.running ? progressView(ui.direct.progress || { step: 'Starting' }) : 'Define a rubric, add responses and run the evaluation to see judgments here.'));
  const s = r.summary;
  return h('div', { class: 'panel' },
    h('h2', {}, 'Results'),
    resultsHeader('direct', r),
    h('div', { class: 'chips' },
      h('span', { class: 'chip' }, 'Agreement with expected ', h('b', {}, s.agreement_rate == null ? '—' : pct(s.agreement_rate)), s.labelled ? ` (${s.labelled} labelled)` : ''),
      h('span', { class: 'chip' }, 'Mean confidence ', h('b', {}, pct(s.mean_confidence))),
      h('span', { class: 'chip' }, 'Positional bias ', h('b', {}, `${s.positional_bias_count}/${s.n}`))),
    h('table', {},
      h('thead', {}, h('tr', {}, ['#', 'Response', 'Judgment & explanation', 'Expected', 'Agree', 'Confidence', 'Positional bias'].map((t) => h('th', {}, t)))),
      h('tbody', {}, r.rows.flatMap((row) => {
        const key = `d${r.round}-${row.response_index}`;
        const main = h('tr', {},
          h('td', {}, row.response_index + 1),
          h('td', { class: 'resp' }, h('div', { class: 'clamp' }, row.response)),
          h('td', {}, h('span', { class: 'badge' }, row.judgment), h('div', { class: 'explain' }, row.explanation),
            h('button', { class: 'link', onclick: () => { expanded.has(key) ? expanded.delete(key) : expanded.add(key); render(); } }, expanded.has(key) ? 'Hide details' : 'Details')),
          h('td', {}, row.expected || '—'),
          h('td', {}, row.agreement == null ? '—' : h('span', { class: row.agreement ? 'ok' : 'no' }, row.agreement ? '✓' : '✗')),
          h('td', { class: 'conf' }, pct(row.confidence), bar(row.confidence, 'var(--good)')),
          h('td', {}, row.positional_bias ? h('span', { class: 'flag', title: `Reversed option order gave “${row.reordered_judgment}”` }, `Flip → ${row.reordered_judgment}`) : h('span', { class: 'flag clear' }, 'Stable')));
        if (!expanded.has(key)) return [main];
        const names = Object.keys(row.scores);
        const dist = (scores) => h('div', { class: 'dist' }, names.map((n) => [h('span', {}, n), bar(scores[n]), h('span', {}, pct(scores[n]))]));
        return [main, h('tr', { class: 'detail' }, h('td', { colspan: 7 },
          h('div', { class: 'row' },
            h('div', {}, h('h3', {}, 'Option likelihoods — original order'), dist(row.scores), h('label', {}, 'Judge reasoning'), h('pre', {}, row.assessment || '')),
            h('div', {}, h('h3', {}, 'Option likelihoods — reversed order'), dist(row.reordered_scores), h('label', {}, 'Judge reasoning'), h('pre', {}, row.reordered_assessment || '')))))];
      }))));
}

function pairwiseResults() {
  const p = state.pairwise, r = p.runs[p.viewRun];
  if (!r) return h('div', { class: 'panel' }, h('div', { class: 'empty' }, ui.pairwise.running ? progressView(ui.pairwise.progress || { step: 'Starting' }) : 'Define a comparison criterion, add at least two responses and run to see the ranking here.'));
  const s = r.summary;
  const respText = Object.fromEntries(r.rows.map((x) => [x.response_index, x.response]));
  return h('div', { class: 'panel' },
    h('h2', {}, 'Results'),
    resultsHeader('pairwise', r),
    h('div', { class: 'chips' },
      h('span', { class: 'chip' }, 'Pair agreement with expected ranking ', h('b', {}, s.pair_agreement_rate == null ? '—' : pct(s.pair_agreement_rate)), s.labelled_pairs ? ` (${s.labelled_pairs} pairs)` : ''),
      h('span', { class: 'chip' }, 'Order-sensitive pairs ', h('b', {}, `${s.order_sensitive_count}/${s.pairs}`))),
    h('h3', {}, 'Ranking by win rate'),
    h('table', {},
      h('thead', {}, h('tr', {}, ['Rank', '#', 'Response', 'Win rate', 'Expected rank', 'Agree', 'Order sensitivity'].map((t) => h('th', {}, t)))),
      h('tbody', {}, r.rows.map((row) => h('tr', {},
        h('td', {}, h('b', {}, row.rank)),
        h('td', {}, row.response_index + 1),
        h('td', { class: 'resp' }, h('div', { class: 'clamp' }, row.response)),
        h('td', { class: 'conf' }, `${pct(row.win_rate)} (${row.wins}/${row.comparisons})`, bar(row.win_rate)),
        h('td', {}, row.expected_rank ?? '—'),
        h('td', {}, row.rank_agreement == null ? '—' : h('span', { class: row.rank_agreement ? 'ok' : 'no' }, row.rank_agreement ? '✓' : '✗')),
        h('td', {}, row.order_sensitive_pairs ? h('span', { class: 'flag' }, `${row.order_sensitive_pairs} pair(s) flip`) : h('span', { class: 'flag clear' }, 'Stable')))))),
    h('h3', { style: 'margin-top:16px' }, 'Pairwise comparisons'),
    h('table', { class: 'pairs' },
      h('thead', {}, h('tr', {}, ['Pair', 'Winner & explanation', 'Preference (A / B)', 'Swapped order'].map((t) => h('th', {}, t)))),
      h('tbody', {}, r.pairs.flatMap((pr) => {
        const key = `p${r.round}-${pr.pair_index}`;
        const main = h('tr', {},
          h('td', {}, `#${pr.a_index + 1} vs #${pr.b_index + 1}`),
          h('td', {}, h('span', { class: 'badge' }, `#${pr.winner + 1} wins`), h('div', { class: 'explain' }, pr.explanation),
            h('button', { class: 'link', onclick: () => { expanded.has(key) ? expanded.delete(key) : expanded.add(key); render(); } }, expanded.has(key) ? 'Hide reasoning' : 'Reasoning')),
          h('td', { class: 'conf', style: 'width:130px' }, `${pct(pr.strength_a)} / ${pct(pr.strength_b)}`, bar(pr.strength_a)),
          h('td', {}, pr.order_sensitive ? h('span', { class: 'flag', title: `Swapped: ${pct(pr.reversed_strength_a)} / ${pct(pr.reversed_strength_b)}` }, `Flip → #${pr.reversed_winner + 1}`) : h('span', { class: 'flag clear' }, `Stable (${pct(pr.reversed_strength_a)} / ${pct(pr.reversed_strength_b)})`)));
        if (!expanded.has(key)) return [main];
        return [main, h('tr', { class: 'detail' }, h('td', { colspan: 4 }, h('div', { class: 'row' },
          h('div', {}, h('label', {}, `Reasoning (A = #${pr.a_index + 1}, B = #${pr.b_index + 1})`), h('pre', {}, pr.assessment || '')),
          h('div', {}, h('label', {}, `Swapped reasoning (A = #${pr.b_index + 1}, B = #${pr.a_index + 1})`), h('pre', {}, pr.reversed_assessment || '')))))];
      }))));
}

// ---------------------------------------------------------------- processes 3 & 4: export and bulk
function highlightJson(obj) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = esc(JSON.stringify(obj, null, 2))
    .replace(/("(?:\\.|[^"\\])*")(\s*:)?/g, (m, s, colon) => (colon ? `<span class="k">${s}</span>${colon}` : `<span class="s">${s}</span>`))
    .replace(/\b(-?\d+(?:\.\d+)?)\b(?![^<]*<\/span>)/g, '<span class="n">$1</span>');
  const pre = h('pre', { class: 'json' }); pre.innerHTML = html; return pre;
}
function download(name, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click();
}
const slug = (s) => (s || 'criterion').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'criterion';

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}

function exportCard(mode) {
  const m = state[mode], b = state.bulk[mode];
  // [tool translate] *_criteria_1 -> *_criteria_json_1
  const json = criteriaToJson(mode, m.criteria, contextObject(m.context), m.evaluator);
  const file = `${slug(json.name)}.${mode}.json`;
  const fmt = mode === 'direct'
    ? 'CSV columns: response, optional context columns (' + (json.context_fields.join(', ') || 'none defined') + '), optional expected.'
    : 'CSV columns: group, response — rows with the same group are compared with each other; optional context columns and expected_rank.';
  let preview = null;
  if (b.result) {
    const rows = parseCsv(b.result);
    preview = h('div', {},
      h('h3', { style: 'margin-top:14px' }, `Results (${rows.length - 1} rows)`),
      h('div', { style: 'overflow:auto;max-height:360px' }, h('table', {},
        h('thead', {}, h('tr', {}, rows[0].map((c) => h('th', {}, c)))),
        h('tbody', {}, rows.slice(1).map((r) => h('tr', {}, r.map((c) => h('td', {}, h('div', { class: 'clamp' }, c)))))))),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => download(`${slug(json.name)}.results.csv`, b.result, 'text/csv') }, 'Download results CSV')));
  }
  return h('div', { class: 'panel' },
    h('h2', {}, mode === 'direct' ? 'Direct assessment criterion' : 'Pairwise comparison criterion'),
    json.name ? highlightJson(json) : h('p', { class: 'hint' }, `Define a criterion in the ${mode === 'direct' ? 'Direct assessment' : 'Pairwise comparison'} tab first.`),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', disabled: !json.name, onclick: () => download(file, JSON.stringify(json, null, 2)) }, 'Export JSON'),
      h('button', { class: 'btn', disabled: !json.name, onclick: () => navigator.clipboard.writeText(JSON.stringify(json, null, 2)) }, 'Copy')),
    h('label', { style: 'margin-top:14px' }, 'Run with the Python toolkit'),
    h('pre', {}, `python3 systemx_eval.py --criteria ${file} --data dataset.csv --out results.csv`),
    h('p', { class: 'hint' }, fmt),
    h('label', {}, 'Or run the toolkit from here on a dataset'),
    h('input', { type: 'file', accept: '.csv,text/csv', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; b.csv = await f.text(); b.filename = f.name; b.result = null; b.error = ''; render(); } }),
    b.filename ? h('p', { class: 'hint' }, `${b.filename}: ${Math.max(0, parseCsv(b.csv).length - 1)} rows`) : null,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', disabled: !json.name || !b.csv || b.running, onclick: async () => {
        b.running = true; b.error = ''; b.progress = 'Starting'; render();
        try {
          // [tool execute] criteria_json + bulk_*_responses -> bulk_*_results
          const out = await streamPost('/api/bulk/run', { criteria: json, csv: b.csv }, (p) => { b.progress = p.message || p.step; render(); });
          b.result = out.csv;
        } catch (err) { b.error = err.message; }
        b.running = false; render();
      } }, b.running ? `Running… ${b.progress}` : 'Run bulk evaluation')),
    b.error ? h('div', { class: 'error' }, b.error) : null,
    preview);
}

function exportView() {
  return [
    h('div', { class: 'col' }, exportCard('direct')),
    h('div', { class: 'col' }, exportCard('pairwise'),
      h('div', { class: 'panel' }, h('h2', {}, 'Python toolkit'),
        h('p', { class: 'hint' }, 'Stand-alone, standard-library-only script. It calls the local Claude Code CLI; replace call_model() to use another provider.'),
        h('a', { href: '/toolkit/systemx_eval.py' }, 'Download systemx_eval.py'))),
  ];
}

// ---------------------------------------------------------------- render
// Progress events only refresh the progress indicators, so edits in progress are not interrupted.
function updateProgress() {
  const u = ui[state.tab];
  if (!u || !u.progress) return;
  document.querySelectorAll('[data-progress]').forEach((el) => el.replaceWith(progressView(u.progress)));
}
function render() {
  const scroll = window.scrollY;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  app.className = state.tab === 'export' ? 'single' : '';
  app.replaceChildren(...[
    state.tab === 'direct' ? [directSetup(), directResults()] :
    state.tab === 'pairwise' ? [pairwiseSetup(), pairwiseResults()] : exportView(),
  ].flat());
  window.scrollTo(0, scroll);
}

document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; rerender(); }));

(async function init() {
  render();
  try {
    [EVALUATORS, CATALOG] = await Promise.all([fetch('/api/evaluators').then((r) => r.json()), fetch('/api/catalog').then((r) => r.json())]);
  } catch {}
  render();
})();
