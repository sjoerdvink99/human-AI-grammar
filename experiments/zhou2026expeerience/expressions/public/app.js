// System X frontend. State fields are named after design identifiers (without version);
// versioned identifiers keep every version in an array so earlier rounds stay available.
import { highlightSQL, escapeHTML as esc } from './sql-highlight.js';

const KEY = 'systemx-author-v1';
const fresh = () => ({
  topics: '',                    // topics_1
  contextCandidates: null,       // context_candidates_1*
  selectedContext: null,
  context: [],                   // context_1, context_2 (+ later revisions of context_2 from P3)
  contextDraft: '',
  contextFeedback: [],           // context_feedback_1, context_feedback_2.. {text, contextText}
  contextConfirmed: false,       // true once context_2 exists
  problemCandidates: null,       // problem_candidates_1*
  selectedProblem: null,
  problemDescription: [],        // problem_description_1, problem_description_2
  problemDraft: '',
  problemConfirmed: false,
  tableSchemas: [],              // table_schemas_1*, table_schemas_2*  (each version = array of records)
  schemasDraft: null,
  schemasConfirmed: false,
  sampleTables: null,            // sample_tables_1*
  sqlSolution: [],               // sql_solution_1, sql_solution_2..
  sqlDraft: '',
  codeFeedback: [],              // code_feedback_1 (with data), code_feedback_2.. (P4) {text, sql, withData}
  sqlConfirmed: false,           // true once sql_solution_2 exists
  solutionSteps: [],             // solution_steps_1*
  author: '',
  workedExample: null,           // worked_example_1
});
let state = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || '{}'));
const busy = {}, errors = {};
const save = () => localStorage.setItem(KEY, JSON.stringify(state));
const last = (a) => a[a.length - 1];
const $author = document.getElementById('view-author');
const $peers = document.getElementById('view-peers');

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function run(key, fn) {
  busy[key] = true; errors[key] = null; render();
  try { await fn(); } catch (e) { errors[key] = e.message; }
  busy[key] = false; save(); render();
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2500);
}

// ---------- transformations (process 1, 3, 4) ----------
const actions = {
  // P1: topics -> [model generate]~ -> context_candidates*
  'generate-contexts': () => {
    if (!state.topics.trim()) return toast('Write a few topics first');
    run('contexts', async () => {
      state.contextCandidates = (await api('/api/context-candidates', { topics: state.topics })).context_candidates;
      state.selectedContext = null;
    });
  },
  // P1: [human select] -> context_1, then [model evaluate]~ -> context_feedback_1
  'select-context': (i) => {
    if (state.contextConfirmed && !confirm('Choosing another context discards everything after it. Continue?')) return;
    const keepTopics = state.topics, keepCands = state.contextCandidates, author = state.author;
    state = Object.assign(fresh(), { topics: keepTopics, contextCandidates: keepCands, author });
    state.selectedContext = +i;
    const text = state.contextCandidates[i];
    state.context = [text];             // context_1
    state.contextDraft = text;
    evaluateContext(text);
  },
  // P1: [human modify] -> context_2, then [model generate]~ -> problem_candidates*
  'confirm-context': () => {
    if (!state.contextDraft.trim()) return toast('The context cannot be empty');
    state.context.push(state.contextDraft.trim());
    state.contextConfirmed = true;
    generateProblems();
  },
  'regenerate-problems': () => generateProblems(),
  // P3: context_2 -> [model evaluate]~ -> context_feedback_2 (human modify closes the loop by saving)
  'check-context-again': () => {
    if (state.contextDraft.trim() !== last(state.context)) state.context.push(state.contextDraft.trim());
    evaluateContext(last(state.context));
  },
  'save-context': () => {
    if (!state.contextDraft.trim()) return toast('The context cannot be empty');
    if (state.contextDraft.trim() !== last(state.context)) { state.context.push(state.contextDraft.trim()); save(); toast('Context saved'); }
    render();
  },
  'revert-context': (i) => { state.contextDraft = state.context[i]; render(); },
  // P1: [human select] -> problem_description_1
  'select-problem': (i) => {
    state.selectedProblem = +i;
    state.problemDescription = [state.problemCandidates[i]];
    state.problemDraft = state.problemCandidates[i];
    state.problemConfirmed = false;
    save(); render();
  },
  // P1: [human modify] -> problem_description_2, then [model generate]~ -> table_schemas_1*
  'confirm-problem': () => {
    if (!state.problemDraft.trim()) return toast('The problem cannot be empty');
    state.problemDescription = [state.problemDescription[0], state.problemDraft.trim()];
    state.problemConfirmed = true;
    generateSchemas();
  },
  'regenerate-schemas': () => {
    if (state.schemasConfirmed && !confirm('Regenerating replaces your edited schemas and sample data. Continue?')) return;
    generateSchemas();
  },
  'add-table': () => { state.schemasDraft.push({ name: 'new_table', description: '', columns: [{ name: 'id', type: 'INTEGER', key: 'PK', references: '', description: '' }] }); render(); },
  'remove-table': (t) => { state.schemasDraft.splice(+t, 1); render(); },
  'add-column': (t) => { state.schemasDraft[+t].columns.push({ name: 'new_column', type: 'TEXT', key: '', references: '', description: '' }); render(); },
  'remove-column': (tc) => { const [t, c] = tc.split('.').map(Number); state.schemasDraft[t].columns.splice(c, 1); render(); },
  // P1: [human modify] -> table_schemas_2*, then [model generate]~ -> sample_tables_1*
  'confirm-schemas': () => {
    if (!state.schemasDraft.length) return toast('Add at least one table');
    state.tableSchemas = [state.tableSchemas[0], structuredClone(state.schemasDraft)];
    state.schemasConfirmed = true;
    generateSamples();
  },
  'regenerate-samples': () => generateSamples(),
  // P1: [human generate] -> sql_solution_1, then [model evaluate]~ -> code_feedback_1 (sees schemas + sample data)
  'submit-sql': () => {
    if (!state.sqlDraft.trim()) return toast('Write your SQL solution first');
    state.sqlSolution = [state.sqlDraft.trim()];
    run('code', async () => {
      const { code_feedback } = await api('/api/code-feedback', {
        context: last(state.context), problem: last(state.problemDescription),
        schemas: last(state.tableSchemas), sampleTables: state.sampleTables, sql: state.sqlSolution[0],
      });
      state.codeFeedback = [{ text: code_feedback, sql: state.sqlSolution[0], withData: true }];
    });
  },
  // P1: [human modify] -> sql_solution_2
  'save-sql': () => {
    if (!state.sqlDraft.trim()) return toast('The SQL cannot be empty');
    if (state.sqlDraft.trim() !== last(state.sqlSolution) || !state.sqlConfirmed) state.sqlSolution.push(state.sqlDraft.trim());
    state.sqlConfirmed = true; save(); render(); toast('SQL saved');
  },
  // P4: context_2 + problem_description_2 + sql_solution_2 -> [model evaluate]~ -> code_feedback_2
  'review-sql-again': () => {
    actions['save-sql']();
    const sql = last(state.sqlSolution);
    run('code', async () => {
      const { code_feedback } = await api('/api/code-feedback-again', { context: last(state.context), problem: last(state.problemDescription), sql });
      state.codeFeedback.push({ text: code_feedback, sql, withData: false });
    });
  },
  'revert-sql': (i) => { state.sqlDraft = state.sqlSolution[i]; render(); },
  // P1: [human decompose] -> solution_steps*
  'add-step': () => { state.solutionSteps.push({ title: '', explanation: '', sql: '' }); render(); },
  'step-from-selection': () => {
    const ta = document.getElementById('steps-sql');
    const sel = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd).trim() : '';
    if (!sel) return toast('Select part of the SQL first');
    state.solutionSteps.push({ title: '', explanation: '', sql: sel }); render();
  },
  'remove-step': (i) => { state.solutionSteps.splice(+i, 1); render(); },
  'move-step': (arg) => {
    const [i, d] = arg.split(':').map(Number), j = i + d;
    if (j < 0 || j >= state.solutionSteps.length) return;
    [state.solutionSteps[i], state.solutionSteps[j]] = [state.solutionSteps[j], state.solutionSteps[i]]; render();
  },
  // P1: [tool compose] -> worked_example_1
  'publish': () => run('publish', async () => {
    const { worked_example } = await api('/api/examples', {
      context: last(state.context), problem: last(state.problemDescription), schemas: last(state.tableSchemas),
      sampleTables: state.sampleTables, sql: last(state.sqlSolution), steps: state.solutionSteps, author: state.author,
    });
    state.workedExample = worked_example;
    toast('Worked example published');
  }),
  'view-in-peers': () => { showView('peers', state.workedExample?.id); },
  'start-over': () => { if (confirm('Start a new worked example? Your current draft is cleared.')) { const author = state.author; state = Object.assign(fresh(), { author }); save(); render(); window.scrollTo(0, 0); } },
};

function evaluateContext(text) {
  run('contextFeedback', async () => {
    const { context_feedback } = await api('/api/context-feedback', { context: text });
    state.contextFeedback.push({ text: context_feedback, contextText: text });
  });
}
function generateProblems() {
  run('problems', async () => {
    state.problemCandidates = (await api('/api/problem-candidates', { context: last(state.context) })).problem_candidates;
    state.selectedProblem = null; state.problemDescription = []; state.problemDraft = ''; state.problemConfirmed = false;
  });
}
function generateSchemas() {
  run('schemas', async () => {
    const { table_schemas } = await api('/api/table-schemas', { context: last(state.context), problem: last(state.problemDescription) });
    state.tableSchemas = [table_schemas];
    state.schemasDraft = structuredClone(table_schemas);
    state.schemasConfirmed = false; state.sampleTables = null;
  });
}
function generateSamples() {
  run('samples', async () => {
    state.sampleTables = (await api('/api/sample-tables', {
      context: last(state.context), problem: last(state.problemDescription), schemas: last(state.tableSchemas),
    })).sample_tables;
  });
}

// ---------- rendering ----------
const loading = (msg) => `<div class="loading">${esc(msg)}</div>`;
const err = (k) => (errors[k] ? `<div class="error">⚠ ${esc(errors[k])}</div>` : '');
const btn = (action, label, { arg = '', cls = '', disabled = false } = {}) =>
  `<button class="${cls}" data-action="${action}" data-arg="${esc(String(arg))}" ${disabled ? 'disabled' : ''}>${label}</button>`;

function stage(n, title, hint, body, { locked = false, done = false } = {}) {
  return `<div class="stage ${locked ? 'locked' : ''} ${done ? 'done' : ''}" id="stage-${n}">
    <h2><span class="num">${done ? '✓' : n}</span>${title}</h2>${hint ? `<p class="hint">${hint}</p>` : ''}${locked ? '' : body}</div>`;
}

function codeEditor(bind, value, { id = '', readonly = false } = {}) {
  return `<div class="code-editor"><pre aria-hidden="true">${highlightSQL(value)}\n</pre>
    <textarea spellcheck="false" ${id ? `id="${id}"` : ''} ${readonly ? 'readonly' : `data-bind="${bind}"`} data-code
      placeholder="SELECT ...">${esc(value)}</textarea></div>`;
}

function feedbackPanel(title, rounds, key, renderRound) {
  const latest = last(rounds);
  return `<div class="feedback"><h3><span>${title}</span>${rounds.length ? `<span>round ${rounds.length}</span>` : ''}</h3>
    ${busy[key] ? loading('The model is reviewing…') : latest ? `<div class="body">${esc(latest.text)}</div>` : '<div class="hint">No feedback yet.</div>'}
    ${err(key)}
    ${rounds.length > 1 ? `<details><summary>Earlier rounds (${rounds.length - 1})</summary>${rounds.slice(0, -1).map((r, i) =>
      `<div class="round"><b>Round ${i + 1}</b>${renderRound ? renderRound(r) : ''}\n${esc(r.text)}</div>`).join('')}</details>` : ''}</div>`;
}

function candidateList(items, selected, action) {
  return `<div class="candidates">${items.map((c, i) => `<div class="candidate ${selected === i ? 'selected' : ''}" data-action="${action}" data-arg="${i}">
    <p>${esc(c)}</p><div>${selected === i ? '<span class="pill">selected</span>' : '<button class="link">Use this</button>'}</div></div>`).join('')}</div>`;
}

export function schemaView(schemas) {
  return `<div class="schemas">${schemas.map((t) => `<div class="schema"><div><b style="font-family:var(--mono)">${esc(t.name)}</b>
    <span class="hint"> — ${esc(t.description)}</span></div><table class="grid" style="width:100%"><tr><th>column</th><th>type</th><th>key</th><th>description</th></tr>
    ${t.columns.map((c) => `<tr><td style="font-family:var(--mono)">${esc(c.name)}</td><td>${esc(c.type)}</td><td>${esc(c.key)}${c.key === 'FK' && c.references ? ` → ${esc(c.references)}` : ''}</td><td>${esc(c.description)}</td></tr>`).join('')}
    </table></div>`).join('')}</div>`;
}

export function tablesView(tables) {
  return `<div class="datatables">${tables.map((t) => `<div class="datatable"><h4>${esc(t.table)} <span class="hint">(${t.rows.length} rows)</span></h4>
    <table class="grid"><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>
    ${t.rows.map((r) => `<tr>${r.map((v) => v === null ? '<td class="null">NULL</td>' : `<td class="${typeof v === 'number' ? 'num' : ''}">${esc(String(v))}</td>`).join('')}</tr>`).join('')}
    </table></div>`).join('')}</div>`;
}

function schemaEditor(schemas) {
  const types = ['INTEGER', 'REAL', 'DECIMAL', 'TEXT', 'VARCHAR', 'DATE', 'TIMESTAMP', 'BOOLEAN'];
  return `<div class="schemas">${schemas.map((t, ti) => `<div class="schema">
    <div class="head"><input type="text" data-schema="${ti}.name" value="${esc(t.name)}" />${btn('remove-table', 'Remove table', { arg: ti, cls: 'danger' })}</div>
    <input type="text" data-schema="${ti}.description" value="${esc(t.description)}" placeholder="What does this table hold?" />
    <table><tr class="hint"><td>column</td><td>type</td><td>key</td><td>references</td><td>description</td><td></td></tr>
    ${t.columns.map((c, ci) => `<tr>
      <td><input class="mono" type="text" data-schema="${ti}.${ci}.name" value="${esc(c.name)}" /></td>
      <td><select class="small" data-schema="${ti}.${ci}.type">${types.map((x) => `<option ${x === c.type ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
      <td><select class="small" data-schema="${ti}.${ci}.key">${['', 'PK', 'FK'].map((x) => `<option value="${x}" ${x === c.key ? 'selected' : ''}>${x || '—'}</option>`).join('')}</select></td>
      <td><input class="mono" type="text" data-schema="${ti}.${ci}.references" value="${esc(c.references || '')}" placeholder="table.col" ${c.key === 'FK' ? '' : 'disabled'} /></td>
      <td><input type="text" data-schema="${ti}.${ci}.description" value="${esc(c.description)}" /></td>
      <td>${btn('remove-column', '✕', { arg: `${ti}.${ci}`, cls: 'link danger' })}</td></tr>`).join('')}
    </table>${btn('add-column', '+ column', { arg: ti, cls: 'link' })}</div>`).join('')}</div>`;
}

export function exampleView(ex) {
  return `<article class="example"><h2>${esc(ex.title)}</h2><div class="hint">by ${esc(ex.author)} · ${new Date(ex.created_at).toLocaleString()}</div>
    <h3>Context</h3><div class="prose">${esc(ex.context)}</div>
    <h3>Problem</h3><div class="prose">${esc(ex.problem_description)}</div>
    <h3>Tables</h3>${schemaView(ex.table_schemas)}
    <h3>Sample data</h3>${tablesView(ex.sample_tables)}
    <h3>Solution, step by step</h3><ol class="steps">${ex.solution_steps.map((s) => `<li><b>${esc(s.title)}</b>
      ${s.explanation ? `<div class="prose">${esc(s.explanation)}</div>` : ''}${s.sql ? `<pre class="code">${highlightSQL(s.sql)}</pre>` : ''}</li>`).join('')}</ol>
    <h3>Complete solution</h3><pre class="code">${highlightSQL(ex.sql_solution)}</pre></article>`;
}

function render() {
  const s = state;
  const html = [];

  html.push(stage(1, 'Your topics', 'What are you interested in? The model writes real-world contexts around these topics.', `
    <textarea data-bind="topics" placeholder="e.g. women's football, indie video games, urban beekeeping">${esc(s.topics)}</textarea>
    <div class="row">${btn('generate-contexts', s.contextCandidates ? 'Regenerate contexts' : 'Generate contexts', { cls: s.contextCandidates ? '' : 'primary', disabled: busy.contexts })}
    ${busy.contexts ? loading('Writing contexts…') : ''}${err('contexts')}
    <span style="flex:1"></span>${btn('start-over', 'Start over', { cls: 'link' })}</div>`, { done: !!s.contextCandidates }));

  const ctxVersions = s.context.length > 1 ? `<div class="versions">Versions: ${s.context.map((_, i) => btn('revert-context', i === 0 ? 'v1 (selected)' : `v${i + 1}`, { arg: i, cls: 'link' })).join(' ')}</div>` : '';
  html.push(stage(2, 'Context', 'Pick one context, read the model\'s feedback, and edit it until it fits you.', `
    ${s.contextCandidates && (!s.contextConfirmed) ? candidateList(s.contextCandidates, s.selectedContext, 'select-context') : ''}
    ${s.contextConfirmed ? `<details><summary class="hint">Choose a different context…</summary>${candidateList(s.contextCandidates, s.selectedContext, 'select-context')}</details>` : ''}
    ${s.selectedContext !== null ? `<div class="split" style="margin-top:14px"><div>
        <textarea data-bind="contextDraft" rows="7">${esc(s.contextDraft)}</textarea>${ctxVersions}
        <div class="row">${s.contextConfirmed
          ? `${btn('save-context', 'Save edits')} ${btn('check-context-again', 'Check context again', { disabled: busy.contextFeedback })}`
          : btn('confirm-context', 'Save context &amp; suggest problems', { cls: 'primary', disabled: busy.contextFeedback })}</div></div>
      ${feedbackPanel('Feedback on context', s.contextFeedback, 'contextFeedback')}</div>` : ''}`,
    { locked: !s.contextCandidates, done: s.contextConfirmed }));

  html.push(stage(3, 'Problem', 'Pick the question your worked example answers, then make it precise.', `
    ${busy.problems ? loading('Suggesting problems…') : ''}${err('problems')}
    ${s.problemCandidates ? candidateList(s.problemCandidates, s.selectedProblem, 'select-problem') : ''}
    <div class="row">${s.problemCandidates ? btn('regenerate-problems', 'Regenerate problems', { disabled: busy.problems }) : ''}</div>
    ${s.selectedProblem !== null ? `<div style="margin-top:12px"><textarea data-bind="problemDraft" rows="4">${esc(s.problemDraft)}</textarea>
      <div class="row">${btn('confirm-problem', s.problemConfirmed ? 'Save problem &amp; redesign tables' : 'Confirm problem &amp; design tables', { cls: s.problemConfirmed ? '' : 'primary', disabled: busy.schemas })}</div></div>` : ''}`,
    { locked: !s.contextConfirmed, done: s.problemConfirmed }));

  html.push(stage(4, 'Table schemas', 'The model proposes tables for the problem. Rename, retype, add or remove tables and columns.', `
    ${busy.schemas ? loading('Designing tables…') : ''}${err('schemas')}
    ${s.schemasDraft && !busy.schemas ? schemaEditor(s.schemasDraft) : ''}
    ${s.schemasDraft ? `<div class="row">${btn('add-table', '+ Add table')} ${btn('regenerate-schemas', 'Regenerate schemas', { disabled: busy.schemas })}
      ${btn('confirm-schemas', s.schemasConfirmed ? 'Save schema changes &amp; regenerate sample data' : 'Confirm schemas &amp; generate sample data', { cls: s.schemasConfirmed ? '' : 'primary', disabled: busy.samples })}</div>` : ''}`,
    { locked: !s.problemConfirmed, done: s.schemasConfirmed }));

  html.push(stage(5, 'Sample tables', 'Sample rows that follow your schemas. They are checked against the schemas before they are shown.', `
    ${busy.samples ? loading('Generating sample data…') : ''}${err('samples')}
    ${s.sampleTables && !busy.samples ? tablesView(s.sampleTables) : ''}
    <div class="row">${s.sampleTables ? btn('regenerate-samples', 'Regenerate sample data', { disabled: busy.samples }) : ''}</div>`,
    { locked: !s.schemasConfirmed, done: !!s.sampleTables }));

  const sqlVersions = s.sqlSolution.length > 1 ? `<div class="versions">Versions: ${s.sqlSolution.map((_, i) => btn('revert-sql', `v${i + 1}`, { arg: i, cls: 'link' })).join(' ')}</div>` : '';
  html.push(stage(6, 'Your SQL solution', 'Write the query that solves the problem yourself. The model reviews it but does not write it for you.', `
    <div class="split"><div>${codeEditor('sqlDraft', s.sqlDraft)}${sqlVersions}
      <div class="row">${!s.codeFeedback.length
        ? btn('submit-sql', 'Submit for feedback', { cls: 'primary', disabled: busy.code })
        : `${btn('save-sql', s.sqlConfirmed ? 'Save SQL' : 'Save revised SQL &amp; continue', { cls: s.sqlConfirmed ? '' : 'primary' })} ${btn('review-sql-again', 'Review SQL again', { disabled: busy.code })}`}</div></div>
    ${feedbackPanel('Feedback on SQL', s.codeFeedback, 'code', (r) => `<pre class="code">${highlightSQL(r.sql)}</pre>`)}</div>`,
    { locked: !s.sampleTables, done: s.sqlConfirmed }));

  html.push(stage(7, 'Solution steps', 'Break your solution into steps a learner can follow. Select part of the query and add it as a step.', `
    ${codeEditor('', last(s.sqlSolution) || '', { id: 'steps-sql', readonly: true })}
    <div class="row">${btn('step-from-selection', 'New step from selected SQL')} ${btn('add-step', '+ Empty step')}</div>
    <div style="margin-top:12px">${s.solutionSteps.map((st, i) => `<div class="step"><div class="head"><span class="n">Step ${i + 1}</span>
      <input type="text" data-step="${i}.title" value="${esc(st.title)}" placeholder="Step title, e.g. Join players to matches" />
      ${btn('move-step', '↑', { arg: `${i}:-1`, cls: 'link' })}${btn('move-step', '↓', { arg: `${i}:1`, cls: 'link' })}${btn('remove-step', '✕', { arg: i, cls: 'link danger' })}</div>
      <textarea data-step="${i}.explanation" rows="2" placeholder="Explain what this step does and why">${esc(st.explanation)}</textarea>
      <textarea data-step="${i}.sql" rows="2" style="font-family:var(--mono);font-size:13px" placeholder="SQL fragment for this step (optional)">${esc(st.sql)}</textarea></div>`).join('')}</div>`,
    { locked: !s.sqlConfirmed, done: s.solutionSteps.length > 0 }));

  html.push(stage(8, 'Publish worked example', 'Everything above is composed into one worked example and shared with your peers.', `
    <div class="row"><input type="text" class="small" style="width:260px" data-bind="author" value="${esc(s.author)}" placeholder="Your name (shown to peers)" />
    ${btn('publish', s.workedExample ? 'Publish again as new example' : 'Compose &amp; publish', { cls: 'primary', disabled: busy.publish || !s.solutionSteps.length })}
    ${busy.publish ? loading('Composing…') : ''}${err('publish')}</div>
    ${s.workedExample ? `${exampleView(s.workedExample)}<div class="row">${btn('view-in-peers', 'See it in peer examples')} ${btn('start-over', 'Author another example')}</div>` : ''}`,
    { locked: !s.sqlConfirmed, done: !!s.workedExample }));

  const y = window.scrollY;
  $author.innerHTML = html.join('');
  window.scrollTo(0, y);
}

// ---------- process 2: peer examples ----------
let peerExamples = [], peerExample = null;
async function renderPeers(selectId) {
  $peers.innerHTML = loading('Loading peer examples…');
  try { peerExamples = (await api('/api/examples')).peer_examples; } catch (e) { $peers.innerHTML = `<div class="error">${esc(e.message)}</div>`; return; }
  if (selectId) peerExample = peerExamples.find((e) => e.id === selectId) || null;
  drawPeers();
}
function drawPeers() {
  $peers.innerHTML = `<h2 style="margin-top:0">Peer examples</h2>
    ${peerExamples.length ? '' : '<p class="hint">No worked examples have been published yet. Author one and it will appear here.</p>'}
    <div class="gallery">${peerExamples.map((e) => `<div class="gcard ${peerExample?.id === e.id ? 'selected' : ''}" data-peer="${e.id}">
      <h3>${esc(e.title)}</h3><div class="meta">${esc(e.author)} · ${new Date(e.created_at).toLocaleDateString()} · ${e.table_schemas.length} tables · ${e.solution_steps.length} steps</div>
      <p>${esc(e.context)}</p></div>`).join('')}</div>
    ${peerExample ? exampleView(peerExample) : ''}`;
}
$peers.addEventListener('click', (ev) => {
  const card = ev.target.closest('[data-peer]');
  if (!card) return;
  peerExample = peerExamples.find((e) => e.id === card.dataset.peer); // [human select] -> peer_example_1
  drawPeers();
  document.querySelector('.example')?.scrollIntoView({ behavior: 'smooth' });
});

function showView(view, selectId) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
  $author.hidden = view !== 'author'; $peers.hidden = view !== 'peers';
  if (view === 'peers') renderPeers(selectId);
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));

// ---------- event delegation for the author view ----------
$author.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.disabled) return;
  actions[el.dataset.action]?.(el.dataset.arg);
});
$author.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.dataset.bind) { state[el.dataset.bind] = el.value; save(); }
  if (el.dataset.code !== undefined) {
    el.previousElementSibling.innerHTML = highlightSQL(el.value) + '\n';
  }
  if (el.dataset.step) { const [i, f] = el.dataset.step.split('.'); state.solutionSteps[+i][f] = el.value; save(); }
  if (el.dataset.schema) {
    const parts = el.dataset.schema.split('.');
    const t = state.schemasDraft[+parts[0]];
    if (parts.length === 2) t[parts[1]] = el.value; else t.columns[+parts[1]][parts[2]] = el.value;
    save();
    if (parts[2] === 'key') render();
  }
});
$author.addEventListener('scroll', (ev) => {
  if (ev.target.dataset?.code !== undefined) ev.target.previousElementSibling.scrollTop = ev.target.scrollTop;
}, true);
$author.addEventListener('keydown', (ev) => {
  if (ev.target.dataset?.code !== undefined && ev.key === 'Tab') {
    ev.preventDefault(); ev.target.setRangeText('  ', ev.target.selectionStart, ev.target.selectionEnd, 'end');
    ev.target.dispatchEvent(new Event('input', { bubbles: true }));
  }
});

render();
