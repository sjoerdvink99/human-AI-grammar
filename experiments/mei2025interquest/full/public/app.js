// System X front end. Each section is named after the design's processes and representations.
const $ = (sel) => document.querySelector(sel);
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const fill = (el, ...children) => el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function pollJob(id, onUpdate) {
  return new Promise((resolve) => {
    let last = '';
    const tick = async () => {
      const job = await api(`/api/jobs/${id}`).catch(() => null);
      if (job) {
        const sig = JSON.stringify(job);
        if (sig !== last) { last = sig; onUpdate(job); }
        if (job.status !== 'running') return resolve(job);
      }
      setTimeout(tick, 1000);
    };
    tick();
  });
}
const pct = (x) => `${Math.round(x * 100)}%`;
const bar = (value, max = 1, cls = '') => h('div', { class: `bar ${cls}` }, h('div', { style: `width:${Math.min(100, (value / max) * 100)}%` }));
const stepList = (job) => h('ul', { class: 'steps' }, job.steps.map((s) => h('li', { class: s.status, title: s.detail || '' }, `[${s.actor}] → ${s.output}`, s.status === 'running' && s.detail ? ` · ${s.detail}` : '')));

const state = { survey: null, userKnowledge: [], previousKnowledge: null, knowledgeVersion: 0, rounds: [] };

async function refreshState() {
  const s = await api('/api/state');
  state.survey = s.survey;
  setKnowledge(s.userKnowledge, s.knowledgeVersion, false);
  return s;
}
function setKnowledge(items, version, highlight = true) {
  if (highlight) state.previousKnowledge = state.userKnowledge;
  state.userKnowledge = items;
  if (version !== undefined) state.knowledgeVersion = version;
  renderKnowledge();
}

// ======================= Process 1: Initialize User Knowledge =======================
function renderOnboarding() {
  $('#workspace').hidden = true;
  const root = $('#onboarding');
  root.hidden = false;
  const survey = state.survey;
  const goals = new Set();
  const answers = {};
  const status = h('div');
  const submit = h('button', { onClick: async () => {
    submit.disabled = true;
    fill(status, h('p', { class: 'muted' }, 'Saving your answers…'));
    try {
      const { jobId } = await api('/api/onboarding', { goals: [...goals], answers });
      const job = await pollJob(jobId, (j) => fill(status, stepList(j)));
      if (job.status === 'error') throw new Error(job.error);
      setKnowledge(job.result.userKnowledge, undefined, false);
      await refreshState();
      showWorkspace();
    } catch (e) {
      status.append(h('p', { class: 'error' }, e.message));
      submit.disabled = false;
    }
  } }, 'Create my preference profile');

  // [human select] onboarding_survey_1 → initial_preferences_1*
  fill(root, h('div', { class: 'onboarding' },
    h('h2', {}, 'Set up your search profile'),
    h('p', { class: 'muted' }, 'Tell the assistant what you usually search for and which information you care about. It generalizes your answers into preferences it can reuse across searches — you can refine them later.'),
    h('h3', {}, '1 · Common search goals'),
    h('div', { class: 'goal-grid' }, survey.goals.map((g) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', onChange: (e) => (e.target.checked ? goals.add(g) : goals.delete(g)) }), ' ', g))),
    h('h3', {}, '2 · Which information matters to you? (answer any you like)'),
    survey.itemQuestions.map((q) => {
      answers[q.id] = { selected: [], other: '' };
      return h('div', { class: 'item-q' },
        h('div', {}, h('strong', {}, q.item), ' — ', q.question),
        h('div', { class: 'opt-grid' }, q.options.map((o) => h('label', { class: 'check' },
          h('input', { type: 'checkbox', onChange: (e) => { const sel = answers[q.id].selected; e.target.checked ? sel.push(o) : sel.splice(sel.indexOf(o), 1); } }), ' ', o))),
        h('input', { type: 'text', placeholder: 'Anything else? (optional)', onInput: (e) => (answers[q.id].other = e.target.value) }));
    }),
    submit, status));
}

// ======================= Knowledge panel (user_knowledge_n) =======================
function renderKnowledge() {
  const prev = new Map((state.previousKnowledge || []).map((k) => [k.id, k]));
  const panel = $('#knowledge-panel');
  const versions = h('details', { onToggle: async (e) => {
    if (!e.target.open) return;
    const list = await api('/api/knowledge/versions');
    fill(versions.querySelector('.vlist'), ...list.slice().reverse().map((v) => h('details', {},
      h('summary', {}, `v${v.version} → v${v.version + 1}: ${v.reason} (${new Date(v.at).toLocaleTimeString()})`),
      h('div', { class: 'small muted' }, `Before this change (${v.count} preferences):`),
      h('ul', { class: 'small' }, v.items.map((k) => h('li', {}, `${k.content} — ${k.scope} (${pct(k.confidence)})`))))));
  } }, h('summary', {}, 'Version history'), h('div', { class: 'vlist small' }, 'Loading…'));

  fill(panel, 
    h('h2', {}, 'What I know about you'),
    h('p', { class: 'small muted' }, `Cross-task preferences · version ${state.knowledgeVersion}`),
    state.userKnowledge.length ? null : h('p', { class: 'muted' }, 'No preferences yet.'),
    state.userKnowledge.map((k) => {
      const p = prev.get(k.id);
      const cls = state.previousKnowledge && !p ? 'new' : p && (p.content !== k.content || p.scope !== k.scope || p.confidence !== k.confidence) ? 'changed' : '';
      return h('div', { class: `pref ${cls}`, title: k.origin ? `origin: ${k.origin}` : '' },
        h('div', { class: 'content' }, k.content),
        h('div', { class: 'scope' }, 'applies to: ', k.scope),
        h('div', { class: 'bar-row' }, bar(k.confidence), h('span', {}, pct(k.confidence))),
        p && p.confidence !== k.confidence ? h('div', { class: 'small muted' }, `was ${pct(p.confidence)}${p.scope !== k.scope ? ` · scope was “${p.scope}”` : ''}`) : null);
    }),
    versions);
}

// ======================= Process 2: Personalized Conversational Search =======================
function renderSearchPanel() {
  const panel = $('#search-panel');
  const input = h('input', { type: 'text', placeholder: 'What are you looking for? e.g. “a light laptop for travelling under $1200”' });
  const form = h('form', { class: 'search-form', onSubmit: (e) => { e.preventDefault(); startSearch(input.value); input.value = ''; } }, input, h('button', { type: 'submit' }, 'Search'));
  fill(panel, h('h2', {}, 'Search'), form, h('div', { id: 'rounds' }));
  input.focus();
  window._searchInput = input;
}

async function startSearch(query) {
  if (!query.trim()) return;
  const previous = state.rounds.at(-1);
  const round = { query, el: h('div', { class: 'round' }), feedback: { wanted: new Set(), unwanted: new Set(), notes: '' } };
  state.rounds.push(round);
  $('#rounds').prepend(round.el);
  fill(round.el, h('p', { class: 'muted' }, `Starting “${query}”…`));
  try {
    const { jobId, searchId } = await api('/api/search', { query, previousSearchId: previous?.searchId });
    round.searchId = searchId;
    let questionStarted = false;
    await pollJob(jobId, (job) => {
      round.job = job;
      renderRound(round);
      if (job.data.questionJobId && !questionStarted) { questionStarted = true; followQuestion(round, job.data.questionJobId); }
    });
  } catch (e) {
    round.el.append(h('p', { class: 'error' }, e.message));
  }
}

function renderRound(round) {
  const job = round.job;
  const d = job.data;
  const isLatest = state.rounds.at(-1) === round;
  fill(round.el, 
    h('div', {}, h('strong', {}, `“${round.query}”`), isLatest ? null : h('span', { class: 'small muted' }, '  · earlier round')),
    h('details', { open: job.status === 'running' || undefined }, h('summary', {}, `Process steps (${job.status})`), stepList(job)),
    d.searchTask ? h('div', { class: 'small muted' }, `Task: ${d.searchTask.itemType} — ${d.searchTask.goal}`, d.searchTask.constraints.length ? ` · constraints: ${d.searchTask.constraints.join('; ')}` : '') : null,
    d.inferredInterests ? [h('h3', {}, 'What I think you care about'), h('div', { class: 'chips' }, d.inferredInterests.map((i) => h('span', { class: 'chip' }, i)))] : null,
    d.inferredInterests ? h('details', {}, h('summary', {}, 'Why these interests?'),
      h('div', { class: 'small' }, h('strong', {}, 'Applicable preferences: '),
        d.relevantKnowledge?.length ? h('ul', {}, d.relevantKnowledge.map((r) => h('li', {}, `${state.userKnowledge.find((k) => k.id === r.knowledgeId)?.content || r.knowledgeId} — ${r.reason}`))) : 'none'),
      h('div', { class: 'small' }, h('strong', {}, 'Similar past tasks: '),
        d.relatedTasks?.length ? h('ul', {}, d.relatedTasks.map((r) => h('li', {}, `${r.text} (similarity ${r.similarity.toFixed(2)})`))) : 'none')) : null,
    d.webPages ? h('details', {}, h('summary', {}, `Visited ${d.webPages.length} web pages`),
      h('ul', { class: 'small' }, d.webPages.map((p) => h('li', {}, h('a', { href: p.url, target: '_blank', rel: 'noopener' }, p.title || p.url), ` (${Math.round(p.htmlLength / 1024)} KB DOM)`)))) : null,
    d.resultsTable ? renderResultsTable(round) : null,
    d.resultsTable ? renderFeedback(round) : null,
    job.status === 'error' ? h('p', { class: 'error' }, job.error, ' ', h('button', { class: 'ghost', onClick: () => startSearch(round.query) }, 'Retry')) : null,
  );
}

// results_table_1 with [human evaluate] controls on each column header (Process 5)
function renderResultsTable(round) {
  const { columns, rows } = round.job.data.resultsTable;
  const fb = round.feedback;
  const locked = !!round.updateJob;
  const colClass = (c) => (fb.wanted.has(c) ? 'wanted' : fb.unwanted.has(c) ? 'unwanted' : '');
  const toggle = (c, kind) => {
    const [mine, other] = kind === 'wanted' ? [fb.wanted, fb.unwanted] : [fb.unwanted, fb.wanted];
    other.delete(c);
    mine.has(c) ? mine.delete(c) : mine.add(c);
    renderRound(round);
  };
  const interestCols = columns.slice(1, -1);
  return h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, columns.map((c) => h('th', { class: colClass(c) }, c,
      interestCols.includes(c) && !locked ? h('span', { class: 'fb' },
        h('button', { title: 'I want this information', class: fb.wanted.has(c) ? 'on-good' : '', onClick: () => toggle(c, 'wanted') }, '👍'),
        h('button', { title: 'I do not need this', class: fb.unwanted.has(c) ? 'on-bad' : '', onClick: () => toggle(c, 'unwanted') }, '👎')) : null)))),
    h('tbody', {}, rows.map((r) => h('tr', {}, columns.map((c) => {
      if (c === 'Source') return h('td', {}, h('a', { href: r.Source, target: '_blank', rel: 'noopener' }, new URL(r.Source).hostname));
      return h('td', { class: `${colClass(c)} ${r[c] ? '' : 'empty'}` }, r[c] || 'not found');
    }))))));
}

// ======================= Process 5: Update User Knowledge from Task History =======================
function renderFeedback(round) {
  const fb = round.feedback;
  if (round.updateJob) {
    const j = round.updateJob;
    return h('div', {},
      h('h3', {}, 'Learning from your feedback'),
      stepList(j),
      j.data.changes?.length ? h('div', { class: 'small' }, h('strong', {}, 'Adjusted preferences:'), h('ul', {}, j.data.changes.map((c) => h('li', {}, c.change)))) : null,
      j.data.proposals ? h('div', { class: 'small' }, h('strong', {}, 'Proposed new preferences:'), j.data.proposals.length ? null : ' none',
        j.data.proposals.map((p) => h('div', { class: `proposal ${p.adopted ? 'adopted' : 'rejected'}` },
          `${p.adopted ? '✓ adopted' : '✗ not adopted'} — ${p.content} (scope: ${p.scope}) · confidence ${pct(p.confidence)} · supported by ${p.overlap.support} task(s)${p.overlap.duplicate ? ' · duplicate' : ''}`))) : null,
      j.status === 'error' ? h('p', { class: 'error' }, j.error) : null);
  }
  const notes = h('textarea', { placeholder: 'Anything else you wanted or did not want to see? (optional)', onInput: (e) => (fb.notes = e.target.value) });
  notes.value = fb.notes;
  const err = h('p', { class: 'error' });
  return h('div', {},
    h('h3', {}, 'Was this the right information?'),
    h('p', { class: 'small muted' }, 'Mark columns with 👍 / 👎 and add a note. Your feedback is stored with this task and used to update your preferences.'),
    notes,
    h('div', { style: 'margin-top:6px; display:flex; gap:8px' },
      h('button', { onClick: async () => {
        try {
          const { jobId } = await api(`/api/search/${round.searchId}/feedback`, { wanted: [...fb.wanted], unwanted: [...fb.unwanted], notes: fb.notes });
          round.updateJob = { steps: [], data: {}, status: 'running' };
          const job = await pollJob(jobId, (j) => { round.updateJob = j; renderRound(round); });
          if (job.status === 'done') setKnowledge(job.result.userKnowledge);
          await refreshKnowledgeQuietly();
        } catch (e) { err.textContent = e.message; }
      } }, 'Submit feedback'),
      h('button', { class: 'ghost', onClick: () => { window._searchInput.value = round.query; window._searchInput.focus(); } }, 'Refine this query')),
    err);
}

async function refreshKnowledgeQuietly() {
  const s = await api('/api/state');
  state.knowledgeVersion = s.knowledgeVersion;
  state.userKnowledge = s.userKnowledge;
  renderKnowledge();
}

// ======================= Processes 3 & 4: clarification / exploratory questions =======================
async function followQuestion(round, jobId) {
  await pollJob(jobId, (job) => { round.questionJob = job; renderQuestionPanel(); });
}

function renderQuestionPanel() {
  const panel = $('#question-panel');
  const round = [...state.rounds].reverse().find((r) => r.questionJob);
  if (!round) {
    fill(panel, h('h2', {}, 'Questions'), h('p', { class: 'muted small' }, 'When you search, I may ask a question to resolve uncertainty about your preferences.'));
    return;
  }
  const job = round.questionJob;
  const d = job.data;
  const knowledgeById = new Map(state.userKnowledge.map((k) => [k.id, k]));
  const scores = new Map((d.entropyScores || []).map((s) => [s.knowledgeId, s]));
  fill(panel, 
    h('h2', {}, d.process === 4 ? 'Getting to know you' : d.process === 3 ? 'Quick clarification' : 'Questions'),
    h('div', { class: 'small muted' }, `For “${round.query}”`),
    h('details', { open: job.status === 'running' || undefined }, h('summary', {}, 'How I chose this question'), stepList(job),
      d.candidates ? h('div', { class: 'small' },
        h('div', {}, `${d.candidates.length} applicable preference(s) → ${d.process === 3 ? 'clarify the most uncertain one (Process 3)' : 'ask an exploratory question (Process 4)'}`),
        d.candidates.map((c) => {
          const s = scores.get(c.knowledgeId);
          return h('div', { class: 'pref', style: d.target?.knowledgeId === c.knowledgeId ? 'border-color: var(--warn)' : '' },
            h('div', {}, (c.knowledge || knowledgeById.get(c.knowledgeId))?.content),
            h('div', { class: 'small muted' }, `applicability ${pct(c.applicability)} — ${c.reason}`),
            s ? h('div', { class: 'bar-row' }, bar(s.total, 2, 'entropy'), h('span', {}, `${s.total.toFixed(2)} bits`)) : null);
        }),
        d.strategy ? h('p', {}, h('strong', {}, `Asking about: ${d.strategy.aspect}`), ` — ${d.strategy.rationale}`) : null) : null),
    d.question ? renderQuestionCard(round) : job.status === 'running' ? h('p', { class: 'muted' }, 'Thinking of a question…') : null,
    job.status === 'error' ? h('p', { class: 'error' }, job.error) : null,
    renderEarlierQuestions(round));
}

// [human specify] clarification_question_1 → clarification_answer_1 (or exploratory)
function renderQuestionCard(round) {
  const q = round.questionJob.data.question;
  if (round.answer) {
    const j = round.answerJob;
    return h('div', { class: 'question-card' },
      h('div', { class: 'q' }, q.question),
      h('div', {}, 'You answered: ', h('strong', {}, round.answer.selected), round.answer.details ? ` — “${round.answer.details}”` : ''),
      j ? stepList(j) : null,
      j?.status === 'done' ? h('p', { class: 'small' }, 'Thanks — your preferences were updated (see left).') : null,
      j?.status === 'error' ? h('p', { class: 'error' }, j.error) : null);
  }
  let selected = null;
  const details = h('textarea', { placeholder: 'Add details (optional)' });
  const err = h('p', { class: 'error' });
  const name = `q_${round.searchId}`;
  return h('div', { class: 'question-card' },
    h('div', { class: 'q' }, q.question),
    h('div', { class: 'small muted', style: 'margin-bottom:6px' }, q.explanation),
    q.options.map((o) => h('label', { class: 'option' }, h('input', { type: 'radio', name, onChange: () => (selected = o) }), o)),
    details,
    h('div', { style: 'margin-top:6px; display:flex; gap:8px' },
      h('button', { onClick: async () => {
        if (!selected) { err.textContent = 'Pick an option first.'; return; }
        try {
          const { jobId } = await api(`/api/search/${round.searchId}/answer`, { selected, details: details.value });
          round.answer = { selected, details: details.value };
          const job = await pollJob(jobId, (j) => { round.answerJob = j; renderQuestionPanel(); });
          if (job.status === 'done') { setKnowledge(job.result.userKnowledge); await refreshKnowledgeQuietly(); }
        } catch (e) { err.textContent = e.message; }
      } }, 'Answer'),
      h('button', { class: 'ghost', onClick: () => { round.dismissed = true; round.answer = { selected: '(skipped)', details: '' }; renderQuestionPanel(); } }, 'Skip')),
    err);
}

function renderEarlierQuestions(current) {
  const earlier = state.rounds.filter((r) => r !== current && r.questionJob?.data.question);
  if (!earlier.length) return null;
  return h('details', {}, h('summary', {}, `Earlier questions (${earlier.length})`),
    h('ul', { class: 'small' }, earlier.map((r) => h('li', {}, r.questionJob.data.question.question, h('br'), h('span', { class: 'muted' }, r.answer ? `→ ${r.answer.selected}` : 'unanswered')))));
}

// ======================= App shell =======================
function showWorkspace() {
  $('#onboarding').hidden = true;
  $('#workspace').hidden = false;
  renderKnowledge();
  renderSearchPanel();
  renderQuestionPanel();
}

$('#redo-setup').addEventListener('click', () => renderOnboarding());
$('#reset').addEventListener('click', async () => {
  if (!confirm('Delete all preferences and task history?')) return;
  await api('/api/reset', {});
  state.rounds = [];
  state.previousKnowledge = null;
  await refreshState();
  renderOnboarding();
});

const initial = await refreshState();
initial.onboarded ? showWorkspace() : renderOnboarding();
