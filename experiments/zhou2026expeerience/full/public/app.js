// System X front end. State names follow design.json identifiers (without version suffix).
// Uses esc() and highlightSql() from sql.js (loaded first).
(() => {

const clone = (v) => JSON.parse(JSON.stringify(v));
const STORAGE_KEY = 'systemx-draft-v1';
const STEPS = ['Context', 'Problem', 'Tables & data', 'Solution', 'Explain & publish'];
const TOPIC_CHIPS = ['SELECT & WHERE', 'ORDER BY', 'JOIN', 'GROUP BY', 'HAVING', 'Aggregate functions', 'Subqueries', 'Outer joins', 'INSERT / UPDATE / DELETE'];

const blank = () => ({
  step: 0,
  topics: '',                // topics_1
  contextCandidates: [],     // context_candidates_1*
  context: '',               // context_1 / context_2 (current text)
  contextVersions: [],       // earlier versions of context, kept for revert
  contextFeedback: [],       // context_feedback_1, _2, … rounds: {feedback, contextText}
  problemCandidates: [],     // problem_candidates_1*
  problemDescription: '',    // problem_description_1 / _2
  tableSchemas: [],          // table_schemas_1 / _2 *
  sampleTables: [],          // sample_tables_1 *
  samplesStale: false,
  sql: '',                   // sql_solution_1 / _2
  codeFeedback: [],          // code_feedback_1, _2, … rounds: {feedback, sqlText, recheck}
  solutionSteps: [],         // solution_steps_1 *
  workedExample: null,       // worked_example_1
  author: '',
});

let state = load();
const busy = new Set();

function load() {
  try {
    return { ...blank(), ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
  } catch {
    return blank();
  }
}
const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
const set = (patch, rerender = true) => {
  Object.assign(state, patch);
  save();
  if (rerender) render();
};

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Runs a generative step with an explicit loading state and error toast.
async function run(key, fn) {
  if (busy.has(key)) return;
  busy.add(key);
  render();
  try {
    await fn();
  } catch (e) {
    toast(e.message);
  } finally {
    busy.delete(key);
    render();
  }
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 6000);
}

const btn = (id, label, { kind = 'primary', key = id, disabled = false, title = '' } = {}) =>
  `<button data-action="${id}" class="${kind}" ${disabled || busy.has(key) ? 'disabled' : ''} title="${esc(title)}">${busy.has(key) ? '<span class="spinner"></span>Working…' : label}</button>`;

// ---------- stepper ----------
function maxReachableStep() {
  if (!state.context.trim()) return 0;
  if (!state.problemDescription.trim()) return 1;
  if (!state.sampleTables.length) return 2;
  if (!state.sql.trim()) return 3;
  return 4;
}

function renderStepper() {
  const max = maxReachableStep();
  document.getElementById('stepper').innerHTML = STEPS.map(
    (s, i) => `<button class="step ${i === state.step ? 'active' : ''} ${i < state.step ? 'done' : ''}" data-goto="${i}" ${i > max ? 'disabled' : ''}><span>${i + 1}</span>${s}</button>`,
  ).join('');
}

// Summary of earlier parts, so the state "a + b" is visible together.
function summary(parts) {
  const items = [];
  if (parts.includes('context')) items.push(`<div><h4>Problem context</h4><p>${esc(state.context)}</p></div>`);
  if (parts.includes('problem')) items.push(`<div><h4>Problem description</h4><p>${esc(state.problemDescription)}</p></div>`);
  return `<section class="summary">${items.join('')}</section>`;
}

// ---------- Step 1: context (process 1 start, process 3 loop) ----------
function renderContextStep() {
  const hasFeedback = state.contextFeedback.length > 0;
  return `
  <div class="cols">
    <section class="card">
      <h2>1 · Topics</h2>
      <p class="hint">Which database topics should your worked-out example practise?</p>
      <input id="topics" class="wide" placeholder="e.g. JOIN, GROUP BY" value="${esc(state.topics)}" />
      <div class="chips">${TOPIC_CHIPS.map((c) => `<button class="chip" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="row">${btn('suggest-contexts', state.contextCandidates.length ? '↻ Suggest other contexts' : 'Suggest problem contexts')}
        <button class="ghost" data-action="open-peers">Need inspiration? Browse peer examples</button></div>
      ${state.contextCandidates.length ? `
        <h3>AI-suggested contexts <small>pick one to start from</small></h3>
        <div class="candidates">${state.contextCandidates.map((c, i) => `
          <article class="candidate ${state.context === c ? 'chosen' : ''}">
            <p>${esc(c)}</p>
            <button class="secondary" data-select-context="${i}">Use this context</button>
          </article>`).join('')}</div>` : ''}
    </section>
    ${state.context || state.contextVersions.length ? `
    <section class="card">
      <h2>2 · Your problem context</h2>
      <p class="hint">Edit the scenario in your own words. Ask for feedback as often as you like.</p>
      <textarea id="context" rows="7">${esc(state.context)}</textarea>
      <div class="row">
        ${btn('evaluate-context', hasFeedback ? '↻ Re-evaluate context' : 'Get AI feedback')}
        <button class="primary" data-action="next">Continue to problem →</button>
      </div>
      ${renderContextFeedback()}
      ${state.contextVersions.length ? `<details class="history"><summary>Earlier versions (${state.contextVersions.length})</summary>
        ${state.contextVersions.map((v, i) => `<div class="version"><p>${esc(v)}</p><button class="ghost" data-restore-context="${i}">Restore</button></div>`).reverse().join('')}</details>` : ''}
    </section>` : ''}
  </div>`;
}

function renderContextFeedback() {
  if (!state.contextFeedback.length) return '';
  const rounds = state.contextFeedback.map((r, i) => {
    const f = r.feedback;
    const stale = r.contextText !== state.context;
    return `<article class="feedback ${i === state.contextFeedback.length - 1 ? '' : 'old'}">
      <header>Feedback round ${i + 1}${stale ? ' <small>(on an earlier version)</small>' : ''}</header>
      <dl><dt>Clarity</dt><dd>${esc(f.clarity)}</dd><dt>Appropriateness</dt><dd>${esc(f.appropriateness)}</dd><dt>Completeness</dt><dd>${esc(f.completeness)}</dd></dl>
      ${f.suggestions.length ? `<ul>${f.suggestions.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
    </article>`;
  });
  const latest = rounds.pop();
  return `<div class="feedback-list">${latest}${rounds.length ? `<details><summary>Earlier feedback (${rounds.length})</summary>${rounds.reverse().join('')}</details>` : ''}</div>`;
}

// ---------- Step 2: problem description ----------
function renderProblemStep() {
  return `${summary(['context'])}
  <section class="card">
    <h2>Problem description</h2>
    <div class="row">${btn('suggest-problems', state.problemCandidates.length ? '↻ Suggest other problems' : 'Suggest problem descriptions')}</div>
    ${state.problemCandidates.length ? `<div class="candidates">${state.problemCandidates.map((c, i) => `
      <article class="candidate ${state.problemDescription === c ? 'chosen' : ''}"><p>${esc(c)}</p>
      <button class="secondary" data-select-problem="${i}">Use this problem</button></article>`).join('')}</div>` : ''}
    ${state.problemDescription || state.problemCandidates.length ? `
      <h3>Your problem statement <small>edit it so it says exactly what the query must answer</small></h3>
      <textarea id="problem" rows="5">${esc(state.problemDescription)}</textarea>` : ''}
    <div class="row"><button class="ghost" data-action="back">← Back</button>
      <button class="primary" data-action="next">Continue to tables →</button></div>
  </section>`;
}

// ---------- Step 3: table schemas + sample tables ----------
function renderTablesStep() {
  const schemas = state.tableSchemas;
  return `${summary(['context', 'problem'])}
  <section class="card">
    <h2>Database tables</h2>
    <div class="row">${btn('gen-schemas', schemas.length ? '↻ Regenerate tables' : 'Generate tables')}</div>
    ${schemas.length ? `<p class="hint">Rename tables and columns, change types, add or remove columns — make the schema fit your problem.</p>
    <div class="schemas">${schemas.map((t, ti) => `
      <div class="schema">
        <div class="schema-head"><input class="mono" data-table-name="${ti}" value="${esc(t.name)}" />
          <button class="ghost danger" data-remove-table="${ti}" title="Remove table">✕</button></div>
        <table><thead><tr><th>column</th><th>type</th><th>constraint</th><th></th></tr></thead><tbody>
        ${t.columns.map((c, ci) => `<tr>
          <td><input class="mono" data-col="${ti}:${ci}:name" value="${esc(c.name)}" /></td>
          <td><input class="mono" data-col="${ti}:${ci}:type" value="${esc(c.type)}" /></td>
          <td><input class="mono" data-col="${ti}:${ci}:constraint" value="${esc(c.constraint)}" /></td>
          <td><button class="ghost danger" data-remove-col="${ti}:${ci}" title="Remove column">✕</button></td></tr>`).join('')}
        </tbody></table>
        <button class="ghost" data-add-col="${ti}">+ column</button>
      </div>`).join('')}
      <button class="ghost add-table" data-action="add-table">+ table</button></div>
    <h2>Dummy data</h2>
    <div class="row">${btn('gen-samples', state.sampleTables.length ? '↻ Regenerate dummy data' : 'Generate dummy data')}
      ${state.samplesStale ? '<span class="warn">Tables changed since the data was generated — regenerate to keep them in sync.</span>' : ''}</div>
    ${renderSampleTables(state.sampleTables)}` : ''}
    <div class="row"><button class="ghost" data-action="back">← Back</button>
      <button class="primary" data-action="next" ${state.sampleTables.length ? '' : 'disabled'}>Continue to solution →</button></div>
  </section>`;
}

function renderSampleTables(samples) {
  return `<div class="samples">${samples.map((s) => `
    <div class="sample"><h4 class="mono">${esc(s.table)}</h4>
    <table class="data"><thead><tr>${s.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${s.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}</div>`;
}

// ---------- Step 4: SQL solution (process 1 check, process 4 loop) ----------
function renderSolutionStep() {
  const checked = state.codeFeedback.length > 0;
  return `${summary(['context', 'problem'])}
  <div class="cols">
    <section class="card">
      <h2>Your SQL solution</h2>
      ${sqlEditor('sql', state.sql)}
      <div class="row">${btn('check-sql', checked ? '↻ Check again' : 'Check my SQL')}
        <button class="ghost" data-action="back">← Back</button>
        <button class="primary" data-action="next">Continue to explanation →</button></div>
      ${renderCodeFeedback()}
    </section>
    <section class="card">
      <h2>Tables</h2>
      ${renderSchemasCompact(state.tableSchemas)}
      ${renderSampleTables(state.sampleTables)}
    </section>
  </div>`;
}

function renderSchemasCompact(schemas) {
  return `<pre class="sql">${schemas.map((t) => highlightSql(`CREATE TABLE ${t.name} (\n${t.columns.map((c) => `  ${c.name} ${c.type}${c.constraint ? ' ' + c.constraint : ''}`).join(',\n')}\n);`)).join('\n')}</pre>`;
}

function renderCodeFeedback() {
  if (!state.codeFeedback.length) return '';
  const rounds = state.codeFeedback.map((r, i) => {
    const f = r.feedback;
    return `<article class="feedback ${f.verdict}">
      <header>Check ${i + 1} <span class="badge ${f.verdict}">${f.verdict === 'accepted' ? '✓ accepted' : 'needs revision'}</span>
        ${r.sqlText !== state.sql ? '<small>(on an earlier version)</small>' : ''}</header>
      <dl><dt>Correctness</dt><dd>${esc(f.correctness)}</dd><dt>Logic</dt><dd>${esc(f.logic)}</dd><dt>Structure</dt><dd>${esc(f.structure)}</dd></dl>
      ${f.issues.length ? `<h5>Issues & suggested corrections</h5><ul>${f.issues.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      ${i < state.codeFeedback.length - 1 ? `<details><summary>Query that was checked</summary><pre class="sql">${highlightSql(r.sqlText)}</pre>
        <button class="ghost" data-restore-sql="${i}">Restore this version</button></details>` : ''}
    </article>`;
  });
  const latest = rounds.pop();
  return `<div class="feedback-list">${latest}${rounds.length ? `<details><summary>Earlier checks (${rounds.length})</summary>${rounds.reverse().join('')}</details>` : ''}</div>`;
}

function sqlEditor(id, value) {
  return `<div class="sql-editor"><pre class="sql" aria-hidden="true">${highlightSql(value)}\n</pre>
    <textarea id="${id}" spellcheck="false" placeholder="SELECT …">${esc(value)}</textarea></div>`;
}

// ---------- Step 5: solution steps + compose ----------
function normalize(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function renderStepsStep() {
  if (state.workedExample) return renderWorkedExample(state.workedExample, true);
  const steps = state.solutionSteps;
  return `${summary(['context', 'problem'])}
  <div class="cols">
    <section class="card">
      <h2>Your SQL solution</h2>
      <p class="hint">Select part of the query, then press “Use selection” on a step to make it that step's snippet.</p>
      <textarea id="sql-readonly" class="mono sql-select" readonly rows="10">${esc(state.sql)}</textarea>
      ${renderSchemasCompact(state.tableSchemas)}
    </section>
    <section class="card">
      <h2>Explain it step by step</h2>
      <ol class="steps">${steps.map((s, i) => {
        const ok = !s.snippet.trim() || normalize(state.sql).includes(normalize(s.snippet));
        return `<li class="step-edit">
          <label>Explanation</label><textarea data-step="${i}:explanation" rows="3">${esc(s.explanation)}</textarea>
          <label>Code snippet</label><textarea class="mono ${ok ? '' : 'invalid'}" data-step="${i}:snippet" rows="2">${esc(s.snippet)}</textarea>
          ${ok ? '' : '<span class="warn">This snippet is not part of your solution.</span>'}
          <div class="row"><button class="ghost" data-use-selection="${i}">Use selection</button>
          <button class="ghost" data-move-step="${i}:-1" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="ghost" data-move-step="${i}:1" ${i === steps.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="ghost danger" data-remove-step="${i}">Remove</button></div></li>`;
      }).join('')}</ol>
      <button class="secondary" data-action="add-step">+ Add step</button>
      <hr />
      <label>Your name (shown to other students)</label>
      <input id="author" class="wide" value="${esc(state.author)}" placeholder="optional" />
      <div class="row"><button class="ghost" data-action="back">← Back</button>
        ${btn('compose', 'Publish worked example', { disabled: !steps.length })}</div>
    </section>
  </div>`;
}

function renderWorkedExample(ex, own = false) {
  return `<article class="card worked-example">
    ${own ? '<p class="success">Your worked-out example is published. Other students can now find it under Peer examples.</p>' : ''}
    <p class="meta">Topics: ${esc(ex.topics)} · by ${esc(ex.author)}</p>
    <h2>Problem context</h2><p>${esc(ex.context)}</p>
    <h2>Problem</h2><p>${esc(ex.problemDescription)}</p>
    <h2>Tables</h2>${renderSchemasCompact(ex.tableSchemas)}${renderSampleTables(ex.sampleTables)}
    ${ex.sqlSolution ? `<h2>Solution</h2><pre class="sql">${highlightSql(ex.sqlSolution)}</pre>` : ''}
    ${ex.solutionSteps?.length ? `<h2>Step by step</h2><ol class="steps-view">${ex.solutionSteps.map((s) => `<li><p>${esc(s.explanation)}</p><pre class="sql">${highlightSql(s.snippet)}</pre></li>`).join('')}</ol>` : ''}
    ${own ? '<div class="row"><button class="primary" data-action="reset">Create another example</button></div>' : ''}
  </article>`;
}

// ---------- process 2: peer examples ----------
let peerView = { topics: null, open: null };

async function openPeers() {
  document.getElementById('peer-drawer').hidden = false;
  peerView.open = null;
  renderPeers();
  try {
    peerView.topics = (await api('/api/peer-examples')).topics;
  } catch (e) {
    toast(e.message);
  }
  renderPeers();
}

function renderPeers() {
  const body = document.getElementById('peer-body');
  if (!peerView.topics) return (body.innerHTML = '<p><span class="spinner"></span>Loading…</p>');
  if (peerView.open) {
    const ex = peerView.open;
    body.innerHTML = `<button class="ghost" data-peer-back>← All topics</button>
      <div class="peer-detail"><h3>Problem context</h3><p>${esc(ex.context)}</p>
      <h3>Database tables</h3>${renderSchemasCompact(ex.tableSchemas)}${renderSampleTables(ex.sampleTables)}</div>`;
    return;
  }
  body.innerHTML = peerView.topics.length
    ? peerView.topics.map((g) => `<section class="topic-card"><h3>${esc(g.topic)} <small>${g.examples.length}</small></h3>
        ${g.examples.map((ex) => `<button class="peer-item" data-peer="${esc(ex.id)}"><span>${esc(ex.context.slice(0, 110))}${ex.context.length > 110 ? '…' : ''}</span><small>by ${esc(ex.author)}</small></button>`).join('')}
      </section>`).join('')
    : '<p>No examples yet.</p>';
}

// ---------- render & events ----------
function render() {
  renderStepper();
  const main = document.getElementById('main');
  const scroll = window.scrollY;
  main.innerHTML = [renderContextStep, renderProblemStep, renderTablesStep, renderSolutionStep, renderStepsStep][state.step]();
  window.scrollTo(0, scroll);
}

const actions = {
  // P1.1 [model generate]~ topics -> context_candidates*
  'suggest-contexts': () => !state.topics.trim() ? toast('Enter at least one topic.') : run('suggest-contexts', async () => {
    const { contextCandidates } = await api('/api/context-candidates', { topics: state.topics });
    set({ contextCandidates }, false);
  }),
  // P1.3 / P3 [model evaluate]~ context -> context_feedback
  'evaluate-context': () => !state.context.trim() ? toast('Write a problem context first.') : run('evaluate-context', async () => {
    const contextText = state.context;
    const { contextFeedback } = await api('/api/context-feedback', { context: contextText });
    set({ contextFeedback: [...state.contextFeedback, { feedback: contextFeedback, contextText }] }, false);
  }),
  // P1.5 [model generate]~ context -> problem_candidates*
  'suggest-problems': () => run('suggest-problems', async () => {
    const { problemCandidates } = await api('/api/problem-candidates', { context: state.context });
    set({ problemCandidates }, false);
  }),
  // P1.8 [model generate]~ -> table_schemas*
  'gen-schemas': () => {
    if (state.tableSchemas.length && !confirm('Replace your current tables with new AI-generated ones?')) return;
    run('gen-schemas', async () => {
      const { tableSchemas } = await api('/api/table-schemas', { context: state.context, problemDescription: state.problemDescription });
      set({ tableSchemas, samplesStale: state.sampleTables.length > 0 }, false);
    });
  },
  // P1.10 [model generate]~ -> sample_tables*
  'gen-samples': () => run('gen-samples', async () => {
    const { sampleTables } = await api('/api/sample-tables', { context: state.context, problemDescription: state.problemDescription, tableSchemas: state.tableSchemas });
    set({ sampleTables, samplesStale: false }, false);
  }),
  // P1.12 [model evaluate]~ (first check, with tables) / P4 recheck (context + problem + SQL)
  'check-sql': () => !state.sql.trim() ? toast('Write your SQL solution first.') : run('check-sql', async () => {
    const recheck = state.codeFeedback.length > 0;
    const sqlText = state.sql;
    const body = { context: state.context, problemDescription: state.problemDescription, sqlSolution: sqlText, recheck };
    if (!recheck) Object.assign(body, { tableSchemas: state.tableSchemas, sampleTables: state.sampleTables });
    const { codeFeedback } = await api('/api/code-feedback', body);
    set({ codeFeedback: [...state.codeFeedback, { feedback: codeFeedback, sqlText, recheck }] }, false);
  }),
  // P1.15 [tool compose] -> worked_example
  compose: () => run('compose', async () => {
    const { workedExample } = await api('/api/worked-examples', {
      author: state.author, topics: state.topics, context: state.context, problemDescription: state.problemDescription,
      tableSchemas: state.tableSchemas, sampleTables: state.sampleTables, sqlSolution: state.sql, solutionSteps: state.solutionSteps,
    });
    set({ workedExample }, false);
  }),
  'add-table': () => set({ tableSchemas: [...state.tableSchemas, { name: `table_${state.tableSchemas.length + 1}`, columns: [{ name: 'id', type: 'INTEGER', constraint: 'PRIMARY KEY' }] }], samplesStale: state.sampleTables.length > 0 }),
  'add-step': () => set({ solutionSteps: [...state.solutionSteps, { explanation: '', snippet: selectedSql() }] }),
  'open-peers': openPeers,
  next: () => {
    if (maxReachableStep() <= state.step) return toast(['Write or choose a problem context first.', 'Write or choose a problem description first.', 'Generate the dummy data first.', 'Write your SQL solution first.'][state.step]);
    set({ step: state.step + 1 });
  },
  back: () => set({ step: Math.max(0, state.step - 1) }),
  reset: () => {
    if (confirm('Start a new worked-out example? Your current draft will be cleared.')) {
      state = blank();
      save();
      render();
    }
  },
};

let lastSelection = '';
function selectedSql() {
  const ta = document.getElementById('sql-readonly');
  if (ta && ta.selectionEnd > ta.selectionStart) return ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
  return lastSelection;
}

const editSchemas = (fn) => {
  const tableSchemas = clone(state.tableSchemas);
  fn(tableSchemas);
  return { tableSchemas, samplesStale: state.sampleTables.length > 0 };
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const d = t.dataset;
  if (d.action) return actions[d.action]?.();
  if (d.goto) return set({ step: Number(d.goto) });
  if (d.chip) {
    const cur = state.topics.split(',').map((s) => s.trim()).filter(Boolean);
    if (!cur.includes(d.chip)) cur.push(d.chip);
    return set({ topics: cur.join(', ') });
  }
  // P1.2 [human select] context_candidates* -> context_1
  if (d.selectContext) {
    const chosen = state.contextCandidates[Number(d.selectContext)];
    const versions = state.context && state.context !== chosen ? [...state.contextVersions, state.context] : state.contextVersions;
    return set({ context: chosen, contextVersions: versions });
  }
  if (d.restoreContext) {
    const v = state.contextVersions[Number(d.restoreContext)];
    return set({ contextVersions: [...state.contextVersions.filter((_, i) => i !== Number(d.restoreContext)), state.context], context: v });
  }
  // P1.6 [human select] problem_candidates* -> problem_description_1
  if (d.selectProblem) return set({ problemDescription: state.problemCandidates[Number(d.selectProblem)] });
  if (d.removeTable) return set(editSchemas((s) => s.splice(Number(d.removeTable), 1)));
  if (d.addCol) return set(editSchemas((s) => s[Number(d.addCol)].columns.push({ name: 'new_column', type: 'TEXT', constraint: '' })));
  if (d.removeCol) {
    const [ti, ci] = d.removeCol.split(':').map(Number);
    return set(editSchemas((s) => s[ti].columns.splice(ci, 1)));
  }
  if (d.restoreSql) return set({ sql: state.codeFeedback[Number(d.restoreSql)].sqlText });
  if (d.useSelection !== undefined) {
    const snip = selectedSql();
    if (!snip) return toast('Select part of your SQL solution first.');
    const steps = clone(state.solutionSteps);
    steps[Number(d.useSelection)].snippet = snip;
    return set({ solutionSteps: steps });
  }
  if (d.moveStep) {
    const [i, dir] = d.moveStep.split(':').map(Number);
    const steps = clone(state.solutionSteps);
    [steps[i], steps[i + dir]] = [steps[i + dir], steps[i]];
    return set({ solutionSteps: steps });
  }
  if (d.removeStep) return set({ solutionSteps: state.solutionSteps.filter((_, i) => i !== Number(d.removeStep)) });
  // P2.1 [human select] peer_examples* -> peer_example
  if (d.peer) {
    api(`/api/peer-examples/${encodeURIComponent(d.peer)}`).then(({ peerExample }) => {
      peerView.open = peerExample;
      renderPeers();
    }, (err) => toast(err.message));
  }
  if (d.peerBack !== undefined) {
    peerView.open = null;
    renderPeers();
  }
});

// Text edits update state without re-rendering (keeps focus); human [modify] steps.
document.addEventListener('input', (e) => {
  const el = e.target;
  queueMicrotask(renderStepper);
  if (el.id === 'topics') return set({ topics: el.value }, false);
  if (el.id === 'context') {
    // P1.4 / P3 [human modify] context -> context_2 (keep the version that received feedback)
    const lastFb = state.contextFeedback.at(-1);
    if (lastFb && lastFb.contextText === state.context && !state.contextVersions.includes(state.context)) state.contextVersions.push(state.context);
    return set({ context: el.value }, false);
  }
  if (el.id === 'problem') return set({ problemDescription: el.value }, false); // P1.7 [human modify]
  if (el.id === 'sql') {
    // P1.11 [human generate] / P1.13, P4 [human modify] sql_solution
    el.previousElementSibling.innerHTML = highlightSql(el.value) + '\n';
    return set({ sql: el.value }, false);
  }
  if (el.id === 'author') return set({ author: el.value }, false);
  if (el.dataset.tableName !== undefined) return set(editSchemas((s) => (s[Number(el.dataset.tableName)].name = el.value)), false);
  if (el.dataset.col) {
    // P1.9 [human modify] table_schemas_1 -> table_schemas_2
    const [ti, ci, field] = el.dataset.col.split(':');
    return set(editSchemas((s) => (s[Number(ti)].columns[Number(ci)][field] = el.value)), false);
  }
  if (el.dataset.step) {
    // P1.14 [human decompose] sql_solution -> solution_steps*
    const [i, field] = el.dataset.step.split(':');
    const steps = clone(state.solutionSteps);
    steps[Number(i)][field] = el.value;
    set({ solutionSteps: steps }, false);
    if (field === 'snippet') {
      const ok = !el.value.trim() || normalize(state.sql).includes(normalize(el.value));
      el.classList.toggle('invalid', !ok);
    }
  }
});

document.addEventListener('scroll', (e) => {
  if (e.target.id === 'sql') e.target.previousElementSibling.scrollTop = e.target.scrollTop;
}, true);
document.addEventListener('selectionchange', () => {
  const ta = document.getElementById('sql-readonly');
  if (ta && document.activeElement === ta && ta.selectionEnd > ta.selectionStart) lastSelection = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
});

document.getElementById('peer-toggle').onclick = openPeers;
document.getElementById('peer-close').onclick = () => (document.getElementById('peer-drawer').hidden = true);
document.getElementById('reset').onclick = actions.reset;
render();
})();
