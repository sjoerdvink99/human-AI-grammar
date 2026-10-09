// System X — frontend. State keys are the design's identifiers (r1 … r14) without versions,
// except where two versions are kept side by side (r3_1/r3_2, r6_1/r6_2, r7_1/r7_2, r9_1/r9_2).
import { highlight, lineRange } from './util.js';

const KEY = 'systemx.session.v1';
const blank = () => ({
  r1: '',
  r2: [],                 // (r2_1: artifact language)*
  r3_1: null, r3_2: null, // (r3: artifact language) chosen / edited
  r3_draft: '',
  r4: [],                 // (r4: evaluation language) rounds: {round, of, text, at}
  r5: [], r5_basis: null, // (r5_1: artifact language)*
  r6_1: null, r6_2: null, r6_draft: '',
  r7_1: [], r7_2: [], r7_basis: null, // (r7: artifact record)*
  r8: [], r8_basis: null, r8_tab: 0,  // (r8_1: artifact tabular)*
  r9_1: null, r9_2: null, r9_draft: '# Write the analysis that tests your hypothesis\nimport pandas as pd\n\n',
  r10: [],                // (r10: evaluation language) rounds: {round, process, of, text}
  r11: [], r11_code: null, // (r11_1: artifact record)*  + the r9_2 text the steps were cut from
  r12: null, r12_md: null, // (r12_1: artifact record)
  busy: {}, errors: {},
});
let S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}'), { busy: {}, errors: {} });
let tab = 'workbench';
let lib = { r13: [], r14: null, loading: false, error: null };

const save = () => { const { busy, errors, ...rest } = S; localStorage.setItem(KEY, JSON.stringify(rest)); };
const set = patch => { Object.assign(S, patch); save(); render(); };

// --- tiny DOM helper -------------------------------------------------------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

// --- model / tool calls ([... ]~ steps get loading, error, regenerate) ------
async function api(path, body, key, onOk) {
  S.busy[key] = true; S.errors[key] = null; render();
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    S.busy[key] = false;
    onOk(data);
  } catch (e) {
    S.busy[key] = false; S.errors[key] = e.message; render();
  }
}
const busy = k => S.busy[k] ? h('span', { class: 'spinner', title: 'Waiting for the model…' }) : null;
const err = k => S.errors[k] ? h('span', { class: 'error' }, S.errors[k]) : null;

// --- operations, named after the design -----------------------------------
// P1: (r1_1) -> [model generate]~ -> (r2_1)*
const generateR2 = () => api('/api/r2', { r1: S.r1 }, 'r2', d => set({ r2: d.r2 }));
// P1: (r2_1)* -> [human select] -> (r3_1), then -> [model evaluate]~ -> (r4_1)
function selectR3(q) {
  set({ r3_1: q, r3_draft: q, r3_2: null, r4: [] });
  evaluateR3(q);
}
// P1 & P3: (r3) -> [model evaluate]~ -> (r3) + (r4)
function evaluateR3(text) {
  api('/api/r4', { r3: text }, 'r4', d => set({ r4: [...S.r4, { round: S.r4.length + 1, of: text, text: d.r4, at: Date.now() }] }));
}
// P1 & P3: (r3) + (r4) -> [human modify] -> (r3_2)
const modifyR3 = () => set({ r3_2: S.r3_draft.trim() });
// P1: (r3_2) -> [model generate]~ -> (r5_1)*
const generateR5 = () => api('/api/r5', { r3: S.r3_2 }, 'r5', d => set({ r5: d.r5, r5_basis: S.r3_2 }));
// P1: (r5_1)* -> [human select] -> (r6_1)
const selectR6 = hyp => set({ r6_1: hyp, r6_draft: hyp, r6_2: null });
// P1: (r6_1) -> [human modify] -> (r6_2)
const modifyR6 = () => set({ r6_2: S.r6_draft.trim() });
// P1: (r3_2) + (r6_2) -> [model generate]~ -> (r7_1)*
const generateR7 = () => api('/api/r7', { r3: S.r3_2, r6: S.r6_2 }, 'r7',
  d => set({ r7_1: d.r7, r7_2: structuredClone(d.r7), r7_basis: S.r3_2 + '\n' + S.r6_2 }));
// P1: (r7_1)* -> [human modify] -> (r7_2)*   (edits are applied in place to r7_2; r7_1 is kept)
// P1: (r3_2)+(r6_2)+(r7_2)* -> [model generate]~ -> (r8_1)*
const generateR8 = () => api('/api/r8', { r3: S.r3_2, r6: S.r6_2, r7: S.r7_2 }, 'r8',
  d => set({ r8: d.r8, r8_tab: 0, r8_basis: JSON.stringify(S.r7_2) }));
// P1: [human generate] -> (r9_1), then (r3_2)+(r6_2)+(r7_2)*+(r8_1)*+(r9_1) -> [model evaluate]~ -> (r10_1)
function generateR9() {
  const code = S.r9_draft;
  set({ r9_1: code, r9_2: null, r10: [] });
  api('/api/r10', { r3: S.r3_2, r6: S.r6_2, r7: S.r7_2, r8: S.r8, r9: code }, 'r10',
    d => set({ r10: [{ round: 1, process: 1, of: code, text: d.r10 }] }));
}
// P1 & P4: (r9) + (r10) -> [human modify] -> (r9_2)
const modifyR9 = () => set({ r9_2: S.r9_draft });
// P4: (r3_2)+(r6_2)+(r9_2) -> [model evaluate]~ -> (r10_2)
function evaluateR9again() {
  const code = S.r9_2;
  api('/api/r10', { r3: S.r3_2, r6: S.r6_2, r9: code }, 'r10',
    d => set({ r10: [...S.r10, { round: S.r10.length + 1, process: 4, of: code, text: d.r10 }] }));
}
// P1: (r9_2) -> [human decompose] -> (r11_1)*
function addStep(textarea, titleEl, purposeEl) {
  const [startLine, endLine] = lineRange(textarea.value, textarea.selectionStart, textarea.selectionEnd);
  const title = titleEl.value.trim();
  if (!title) { S.errors.r11 = 'Give the step a title.'; return render(); }
  S.errors.r11 = null;
  const steps = [...(S.r11_code === S.r9_2 ? S.r11 : []), { title, purpose: purposeEl.value.trim(), startLine, endLine }]
    .sort((a, b) => a.startLine - b.startLine);
  set({ r11: steps, r11_code: S.r9_2 });
}
// P1: all -> [tool compose] -> (r12_1)
const composeR12 = () => api('/api/r12',
  { id: S.r12?.id, r3: S.r3_2, r6: S.r6_2, r7: S.r7_2, r8: S.r8, r9: S.r9_2, r11: S.r11 }, 'r12',
  d => set({ r12: d.r12, r12_md: d.markdown }));
// P2: (r13_1)* -> [human select] -> (r14_1)
async function loadLibrary() {
  lib.loading = true; render();
  try { lib.r13 = (await (await fetch('/api/r13')).json()).r13; lib.error = null; } catch (e) { lib.error = e.message; }
  lib.loading = false; render();
}
async function selectR14(id) {
  const res = await fetch(`/api/r13/${id}`); const d = await res.json();
  lib.r14 = res.ok ? d.r14 : null; lib.error = res.ok ? null : d.error; render();
}

// --- views -----------------------------------------------------------------
function panel(n, title, id, unlocked, hint, ...body) {
  return h('section', { class: 'panel' + (unlocked ? '' : ' locked') },
    h('h2', {}, h('span', { class: 'num' }, n), title, h('span', { class: 'id' }, id)),
    hint && h('p', { class: 'hint' }, hint),
    unlocked ? body : null);
}
const textarea = (key, attrs = {}) => h('textarea', { value: S[key], oninput: e => { S[key] = e.target.value; save(); }, ...attrs });
const stale = (basis, now, what) => basis != null && basis !== now ? h('p', { class: 'stale' }, `⚠ ${what} changed since this was generated — regenerate if needed.`) : null;

function evalList(rounds, label) {
  if (!rounds.length) return null;
  const last = rounds[rounds.length - 1];
  const older = rounds.slice(0, -1).reverse();
  return h('div', {},
    h('div', { class: 'eval' }, h('span', { class: 'meta' }, `${label} · round ${last.round}`), last.text),
    older.length ? h('details', { class: 'rounds' }, h('summary', {}, `Earlier rounds (${older.length})`),
      older.map(r => h('div', { class: 'eval' }, h('span', { class: 'meta' }, `round ${r.round}`),
        h('div', { class: 'quote' }, r.of.length > 300 ? r.of.slice(0, 300) + '…' : r.of), '\n', r.text))) : null);
}

function editor({ value, readOnly, onInput, covered, ref }) {
  const pre = h('pre', { 'aria-hidden': 'true' });
  const gutter = h('div', { class: 'gutter' });
  const ta = h('textarea', { spellcheck: 'false', readonly: readOnly || null, value, rows: Math.max(14, value.split('\n').length + 1) });
  const paint = () => {
    pre.innerHTML = highlight(ta.value) + '\n ';
    const n = ta.value.split('\n').length;
    gutter.innerHTML = Array.from({ length: n }, (_, i) =>
      covered?.has(i + 1) ? `<span style="color:var(--accent);font-weight:600">${i + 1}</span>` : String(i + 1)).join('\n');
  };
  ta.addEventListener('input', () => { paint(); onInput?.(ta.value); });
  ta.addEventListener('scroll', () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gutter.style.transform = `translateY(${-ta.scrollTop}px)`; });
  ta.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !readOnly) {
      e.preventDefault();
      ta.setRangeText('    ', ta.selectionStart, ta.selectionEnd, 'end'); paint(); onInput?.(ta.value);
    }
  });
  paint();
  if (ref) ref.el = ta;
  return h('div', { class: 'editor' }, h('div', { style: 'overflow:hidden' }, gutter), h('div', { class: 'surface' }, pre, ta));
}

function dataTable(cols, rows, nullClass = true) {
  return h('div', { class: 'tablewrap' }, h('table', {},
    h('thead', {}, h('tr', {}, cols.map(c => h('th', {}, c)))),
    h('tbody', {}, rows.map(r => h('tr', {}, r.map(v => v === null ? h('td', { class: nullClass ? 'null' : '' }, 'null') : h('td', {}, String(v))))))));
}

function planView(p, md) {
  const download = (name, text, type) => {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click();
  };
  return h('div', { class: 'plan' },
    h('h3', {}, p.title),
    h('p', {}, h('b', {}, 'Research question. '), p.researchQuestion),
    h('p', {}, h('b', {}, 'Hypothesis. '), p.hypothesis),
    h('p', {}, 'IV: ', p.variables.independent.map(v => h('span', { class: 'tag' }, v)),
      ' DV: ', p.variables.dependent.map(v => h('span', { class: 'tag' }, v)),
      ' Other: ', p.variables.other.map(v => h('span', { class: 'tag' }, v))),
    h('h3', {}, 'Variables'),
    dataTable(['name', 'role', 'type', 'description', 'values'], p.variables.definitions.map(v => [v.name, v.role, v.type, v.description, v.values])),
    h('h3', {}, 'Mock datasets'),
    h('ul', {}, p.datasets.map(d => h('li', {}, h('b', {}, d.name), ` — ${d.scenario} (${d.rowCount} rows)`))),
    h('h3', {}, `Analysis steps · ${p.codeCoverage.linesInSteps}/${p.codeCoverage.totalLines} lines covered`),
    p.analysisSteps.map(s => h('div', { class: 'step' },
      h('header', {}, h('b', {}, `${s.order}. ${s.title}`), h('span', { class: 'meta' }, `lines ${s.startLine}–${s.endLine}`)),
      s.purpose && h('div', { class: 'hint', style: 'margin:4px 0 0' }, s.purpose),
      h('pre', { class: 'code', html: highlight(s.code) }))),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', onclick: () => download('plan.json', JSON.stringify(p, null, 2), 'application/json') }, 'Download JSON'),
      md && h('button', { class: 'ghost', onclick: () => download('plan.md', md, 'text/markdown') }, 'Download Markdown')));
}

function workbench() {
  const out = [];
  // 1. r1 -> r2*
  out.push(panel(1, 'Topic', 'r1 · instruction', true, 'What would you like to study? A topic, an observation, or a hunch.',
    textarea('r1', { placeholder: 'e.g. how late-night phone use affects teenagers’ sleep', rows: 3 }),
    h('div', { class: 'row' },
      h('button', { onclick: generateR2, disabled: S.busy.r2 || null }, S.r2.length ? 'Regenerate questions' : 'Generate research questions'),
      busy('r2'), err('r2'))));

  // 2. r2* -> [human select] -> r3_1
  out.push(panel(2, 'Pick a research question', 'r2* → r3', S.r2.length > 0, 'Choose the candidate closest to what you want to ask. You can reword it next.',
    h('div', { class: 'cards' }, S.r2.map(q => h('button', { class: 'card' + (q === S.r3_1 ? ' chosen' : ''), onclick: () => selectR3(q) }, q)))));

  // 3. r3 + r4 -> [human modify] -> r3_2 ; process 3 loop
  out.push(panel(3, 'Refine the question', 'r3 + r4 · process 1 & 3', !!S.r3_1,
    'The model critiques the question. Edit it, accept, and ask for another critique as often as you like.',
    h('div', { class: 'cols' },
      h('div', {},
        h('span', { class: 'meta' }, 'Selected (r3_1)'), h('div', { class: 'quote' }, S.r3_1), h('br'),
        h('span', { class: 'meta' }, S.r3_2 ? 'Current question (r3_2) — edit and accept again to update' : 'Your edit'),
        textarea('r3_draft', { rows: 4 }),
        h('div', { class: 'row' },
          h('button', { onclick: modifyR3 }, S.r3_2 ? 'Update question' : 'Accept question'),
          S.r3_2 && h('button', { class: 'ghost', disabled: S.busy.r4 || null, onclick: () => { modifyR3(); evaluateR3(S.r3_2); } }, 'Critique again'))),
      h('div', {}, busy('r4'), err('r4'),
        S.errors.r4 && h('button', { class: 'small ghost', onclick: () => evaluateR3(S.r3_2 || S.r3_1) }, 'Retry'),
        evalList(S.r4, 'Critique'))),
  ));

  // 4. r3_2 -> r5* -> [human select] -> r6_1 -> [human modify] -> r6_2
  out.push(panel(4, 'Hypothesis', 'r5* → r6', !!S.r3_2, 'Generate candidate hypotheses for your question, pick one, then edit it.',
    h('div', { class: 'row' },
      h('button', { onclick: generateR5, disabled: S.busy.r5 || null }, S.r5.length ? 'Regenerate hypotheses' : 'Generate hypotheses'), busy('r5'), err('r5')),
    stale(S.r5_basis, S.r3_2, 'The question'),
    h('div', { class: 'cards', style: 'margin-top:10px' }, S.r5.map(x => h('button', { class: 'card' + (x === S.r6_1 ? ' chosen' : ''), onclick: () => selectR6(x) }, x))),
    S.r6_1 && h('div', { style: 'margin-top:12px' },
      h('span', { class: 'meta' }, S.r6_2 ? 'Current hypothesis (r6_2)' : 'Edit the chosen hypothesis (r6_1)'),
      textarea('r6_draft', { rows: 3 }),
      h('div', { class: 'row' }, h('button', { onclick: modifyR6 }, S.r6_2 ? 'Update hypothesis' : 'Accept hypothesis'),
        S.r6_2 && h('span', { class: 'meta' }, '✓ accepted')))));

  // 5. r3_2 + r6_2 -> r7_1* -> [human modify] -> r7_2*
  const varsChanged = S.r7_1.length && JSON.stringify(S.r7_1) !== JSON.stringify(S.r7_2);
  const upd = (i, k) => e => { S.r7_2[i][k] = e.target.value; save(); };
  out.push(panel(5, 'Variables', 'r7* · records', !!S.r6_2, 'The model proposes the variables; edit names, roles, types and measurement.',
    h('div', { class: 'row' },
      h('button', { onclick: generateR7, disabled: S.busy.r7 || null }, S.r7_1.length ? 'Regenerate variables' : 'Generate variables'), busy('r7'), err('r7'),
      varsChanged && h('button', { class: 'ghost small', onclick: () => set({ r7_2: structuredClone(S.r7_1) }) }, 'Reset to generated (r7_1)')),
    stale(S.r7_basis, S.r3_2 + '\n' + S.r6_2, 'The question or hypothesis'),
    S.r7_2.length > 0 && h('div', { style: 'margin-top:10px' }, h('table', {},
      h('thead', {}, h('tr', {}, ['name', 'role', 'type', 'description', 'values', ''].map(c => h('th', {}, c)))),
      h('tbody', {}, S.r7_2.map((v, i) => h('tr', {},
        h('td', { style: 'width:15%' }, h('input', { value: v.name, oninput: upd(i, 'name') })),
        h('td', { style: 'width:13%' }, h('select', { onchange: upd(i, 'role') },
          ['independent', 'dependent', 'control', 'moderator', 'mediator', 'identifier'].map(o => h('option', { selected: o === v.role || null }, o)))),
        h('td', { style: 'width:12%' }, h('select', { onchange: upd(i, 'type') },
          ['numeric', 'categorical', 'ordinal', 'binary', 'text', 'datetime'].map(o => h('option', { selected: o === v.type || null }, o)))),
        h('td', {}, h('input', { value: v.description, oninput: upd(i, 'description') })),
        h('td', { style: 'width:14%' }, h('input', { value: v.values, oninput: upd(i, 'values') })),
        h('td', {}, h('button', { class: 'small danger', onclick: () => set({ r7_2: S.r7_2.filter((_, j) => j !== i) }) }, '×')))))),
      h('div', { class: 'row' }, h('button', { class: 'ghost small', onclick: () => set({ r7_2: [...S.r7_2, { name: '', role: 'control', type: 'numeric', description: '', values: '' }] }) }, '+ Add variable')))));

  // 6. r3_2 + r6_2 + r7_2* -> r8_1*
  const ds = S.r8[S.r8_tab] || S.r8[0];
  out.push(panel(6, 'Mock datasets', 'r8* · tables', S.r7_2.length > 0, 'Small synthetic datasets in your variables’ shape, to think through the analysis before collecting data.',
    h('div', { class: 'row' },
      h('button', { onclick: generateR8, disabled: S.busy.r8 || null }, S.r8.length ? 'Regenerate datasets' : 'Generate mock datasets'), busy('r8'), err('r8')),
    stale(S.r8_basis, JSON.stringify(S.r7_2), 'The variables'),
    ds && h('div', { style: 'margin-top:10px' },
      h('div', { class: 'subtabs' }, S.r8.map((d, i) => h('button', { class: d === ds ? 'active' : '', onclick: () => set({ r8_tab: i }) }, d.name))),
      h('p', { class: 'hint' }, ds.scenario, ' · ', `${ds.rows.length} rows`),
      dataTable(ds.columns, ds.rows))));

  // 7. [human generate] r9_1 -> [model evaluate] r10_1 -> [human modify] r9_2 ; process 4 loop
  out.push(panel(7, 'Analysis code', 'r9 + r10 · process 1 & 4', S.r8.length > 0,
    'Write Python that tests the hypothesis on data shaped like the mock datasets. Submit it for review, revise, and request more reviews.',
    h('div', { class: 'cols' },
      h('div', {},
        h('span', { class: 'meta' }, S.r9_2 ? 'Current code (r9_2)' : S.r9_1 ? 'Revise your code (r9_1 → r9_2)' : 'Your code (r9_1)'),
        editor({ value: S.r9_draft, onInput: v => { S.r9_draft = v; save(); } }),
        h('div', { class: 'row' },
          !S.r9_1
            ? h('button', { onclick: generateR9, disabled: S.busy.r10 || !S.r9_draft.trim() || null }, 'Submit for review')
            : [h('button', { onclick: modifyR9 }, S.r9_2 ? 'Update code' : 'Accept revision'),
               S.r9_2 && h('button', { class: 'ghost', disabled: S.busy.r10 || null, onclick: () => { modifyR9(); evaluateR9again(); } }, 'Review again'),
               h('button', { class: 'ghost small', title: 'Start over: resubmit as a first draft with full context', onclick: () => set({ r9_1: null, r9_2: null, r10: [] }) }, 'Restart review')])),
      h('div', {}, busy('r10'), err('r10'), evalList(S.r10, 'Code review')))));

  // 8. r9_2 -> [human decompose] -> r11*
  const steps = S.r11_code === S.r9_2 ? S.r11 : [];
  const covered = new Set(steps.flatMap(s => Array.from({ length: s.endLine - s.startLine + 1 }, (_, i) => s.startLine + i)));
  const total = (S.r9_2 || '').split('\n').length;
  const ref = {}, titleEl = h('input', { placeholder: 'Step title, e.g. “Load and clean data”' }), purposeEl = h('input', { placeholder: 'Purpose (optional)' });
  out.push(panel(8, 'Break the analysis into steps', 'r11* · records', !!S.r9_2,
    'Select lines in the code, name what they do, and add them as a step. Covered lines are highlighted in the gutter.',
    S.r11.length > 0 && S.r11_code !== S.r9_2 && h('p', { class: 'stale' }, '⚠ The code changed after you defined steps; earlier steps were cleared for the new version.'),
    h('div', { class: 'cols' },
      h('div', {}, editor({ value: S.r9_2 || '', readOnly: true, covered, ref })),
      h('div', {},
        titleEl, h('div', { style: 'height:6px' }), purposeEl,
        h('div', { class: 'row' }, h('button', { onclick: () => addStep(ref.el, titleEl, purposeEl) }, 'Add selection as step'), err('r11')),
        h('div', { class: 'coverage', title: `${covered.size}/${total} lines` }, h('div', { style: `width:${(100 * covered.size / total) || 0}%` })),
        h('span', { class: 'meta' }, `${covered.size}/${total} lines in steps`),
        h('div', { class: 'steps' }, steps.map((s, i) => h('div', { class: 'step' },
          h('header', {}, h('b', {}, `${i + 1}. ${s.title}`), h('span', { class: 'meta' }, `lines ${s.startLine}–${s.endLine}`),
            h('button', { class: 'small danger', onclick: () => set({ r11: steps.filter((_, j) => j !== i) }) }, '×')),
          s.purpose && h('div', { class: 'hint', style: 'margin:2px 0 0' }, s.purpose))))))));

  // 9. [tool compose] -> r12
  out.push(panel(9, 'Compose the plan', 'r12 · record', steps.length > 0,
    'Assembles question, hypothesis, variables, datasets, code and steps into one plan and saves it to the Library.',
    h('div', { class: 'row' }, h('button', { onclick: composeR12, disabled: S.busy.r12 || null }, S.r12 ? 'Recompose plan' : 'Compose plan'), busy('r12'), err('r12')),
    S.r12 && planView(S.r12, S.r12_md)));
  return out;
}

function library() {
  return h('div', { class: 'lib' },
    h('section', { class: 'panel' },
      h('h2', {}, 'Saved plans', h('span', { class: 'id' }, 'r13*')),
      lib.loading && h('span', { class: 'spinner' }), lib.error && h('p', { class: 'error' }, lib.error),
      !lib.loading && !lib.r13.length && h('p', { class: 'hint' }, 'No plans yet. Compose one in the Workbench.'),
      h('div', { class: 'cards' }, lib.r13.map(p => h('button', { class: 'card' + (lib.r14?.id === p.id ? ' chosen' : ''), onclick: () => selectR14(p.id) },
        h('b', {}, p.title), h('br'), h('span', { class: 'meta' }, `${new Date(p.createdAt).toLocaleString()} · ${p.steps} steps`))))),
    h('section', { class: 'panel' },
      h('h2', {}, 'Plan', h('span', { class: 'id' }, 'r14')),
      lib.r14 ? [planView(lib.r14),
        h('div', { class: 'row' },
          h('a', { href: `/api/r13/${lib.r14.id}.md`, target: '_blank' }, 'Open Markdown'),
          h('button', { class: 'danger small', onclick: async () => { await fetch(`/api/r13/${lib.r14.id}`, { method: 'DELETE' }); lib.r14 = null; loadLibrary(); } }, 'Delete'))]
        : h('p', { class: 'hint' }, 'Select a plan on the left.')));
}

function render() {
  const app = document.getElementById('app');
  const y = window.scrollY;
  app.replaceChildren(...(tab === 'workbench' ? workbench() : [library()]));
  window.scrollTo(0, y);
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
}

document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
  tab = b.dataset.tab; render(); if (tab === 'library') loadLibrary();
}));
document.getElementById('reset').addEventListener('click', () => {
  if (confirm('Start a new project? The current workbench will be cleared (saved plans stay in the Library).')) { S = blank(); save(); tab = 'workbench'; render(); }
});
render();
