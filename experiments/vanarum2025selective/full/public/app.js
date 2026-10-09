// Client state: one field per representation in design.json (identifier without version).
const STORAGE_KEY = 'system-x-state-v1';
const $ = (s) => document.querySelector(s);

let config = { advisor_prompt: '', scripted_topics: [], max_followups: 8 };
let pending = null; // {label, retry} while a model call runs or failed

function freshState(advisorPrompt) {
  return {
    phase: 'start',
    advisorPrompt,             // advisor_prompt
    intakeQuestion: null,      // intake_question
    activityContext: [],       // activity_context: [{question, answer}]
    followupQuestion: null,    // followup_question
    coverage: null,            // {covered_topics, uncovered_topics}
    activitySummary: null,     // activity_summary
    activityOptions: [],       // activity_options*
    preferredOption: null,     // preferred_option
    preferenceReason: null,    // preference_reason
    counterproposals: [],      // counterproposal versions (kept for comparison/agreement)
    negotiationResponses: [],  // negotiation_response per round
    agreedOption: null,        // agreed_option
    finalDecision: null,       // final_decision
    messages: [],              // chat log: {from, text, kind?, ref?}
  };
}

let state;

function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Run a model step with loading state, error display and retry; `next` runs after success. */
async function modelStep(label, fn, next) {
  const retry = () => modelStep(label, fn, next);
  pending = { label, retry, error: null };
  render();
  let ok = false;
  try {
    await fn();
    pending = null;
    ok = true;
  } catch (e) {
    pending = { label, retry, error: e.message };
  }
  save();
  render();
  if (ok && next) next();
}

function say(from, text, extra = {}) { state.messages.push({ from, text, ...extra }); }

// ---- Process 1 transformations -------------------------------------------

// advisor_prompt_1 -> [model generate]~ -> intake_question_1
function requestIntakeQuestion() {
  state.phase = 'interview';
  modelStep('Advisor is preparing a question…', async () => {
    const { intake_question } = await api('/api/intake_question', { advisor_prompt: state.advisorPrompt });
    state.intakeQuestion = intake_question;
    say('advisor', intake_question);
  });
}

// intake_question_1 / followup_question_1 -> [human specify] -> activity_context_1
function answerQuestion(answer) {
  const question = state.followupQuestion || state.intakeQuestion;
  state.activityContext.push({ question, answer });
  say('user', answer);
  state.followupQuestion = null;
  requestFollowup();
}

// activity_context_1 -> [model generate]~ -> activity_context_1 + followup_question_1
// Loop check (code): stop when the model reports all scripted topics covered, or after max_followups.
function requestFollowup() {
  const followupsAsked = state.activityContext.length - 1;
  if (followupsAsked >= config.max_followups) return requestSummary();
  modelStep('Advisor is thinking…', async () => {
    const r = await api('/api/followup_question', { advisor_prompt: state.advisorPrompt, activity_context: state.activityContext });
    state.coverage = { covered_topics: r.covered_topics, uncovered_topics: r.uncovered_topics };
    if (r.all_covered) { state.phase = 'summary'; return; }
    state.followupQuestion = r.followup_question;
    say('advisor', r.followup_question);
  }, () => { if (state.phase === 'summary') requestSummary(); });
}

// activity_context_1 -> [model compose]~ -> activity_summary_1
function requestSummary() {
  state.phase = 'summary';
  modelStep('Advisor is summarizing what you shared…', async () => {
    const { activity_summary } = await api('/api/activity_summary', { activity_context: state.activityContext });
    state.activitySummary = activity_summary;
    say('advisor', `Thanks — here's what I've heard:\n\n${activity_summary}`, { kind: 'summary' });
  }, requestOptions);
}

// activity_summary_1 -> [model generate]~ -> activity_options_1*
function requestOptions() {
  state.phase = 'options';
  modelStep('Advisor is preparing three options for you…', async () => {
    const { activity_options } = await api('/api/activity_options', { activity_summary: state.activitySummary });
    state.activityOptions = activity_options;
    say('advisor', 'Based on that, here are three options. Which one appeals to you most?', { kind: 'options', ref: activity_options });
  });
}

// activity_options_1* -> [human select] -> preferred_option_1
function choosePreferred(option) {
  state.preferredOption = option;
  state.phase = 'reason';
  say('user', `I'd choose: ${option.title}`);
  say('advisor', 'What makes this option appeal to you?', { kind: 'ui' });
  save();
  render();
}

// preferred_option_1 -> [human specify] -> preferred_option_1 + preference_reason_1
function giveReason(reason) {
  state.preferenceReason = reason;
  say('user', reason);
  state.phase = 'negotiate';
  requestCounterproposal();
}

// preferred_option_1 + preference_reason_1 -> [model generate]~ -> counterproposal_1
function requestCounterproposal() {
  modelStep('Advisor is considering your choice…', async () => {
    const { counterproposal } = await api('/api/counterproposal', { preferred_option: state.preferredOption, preference_reason: state.preferenceReason });
    state.counterproposals.push(counterproposal);
    say('advisor', counterproposal.rationale, { kind: 'proposal', ref: state.counterproposals.length - 1 });
  });
}

// counterproposal_1 -> [human specify] -> counterproposal_1 + negotiation_response_1
function respondToProposal(response) {
  state.negotiationResponses.push(response);
  say('user', response);
  requestModification();
}

// counterproposal_1 + negotiation_response_1 -> [model modify]~ -> counterproposal_1 (loop)
function requestModification() {
  const current = state.counterproposals.at(-1);
  const response = state.negotiationResponses.at(-1);
  modelStep('Advisor is revising the suggestion…', async () => {
    const { counterproposal } = await api('/api/counterproposal/modify', { counterproposal: current, negotiation_response: response });
    state.counterproposals.push(counterproposal);
    say('advisor', counterproposal.rationale, { kind: 'proposal', ref: state.counterproposals.length - 1 });
  });
}

// counterproposal_1 -> [human select] -> agreed_option_1
function agreeOn(option, source) {
  state.agreedOption = { title: option.title, description: option.description, source };
  say('user', `Let's agree on: ${option.title}`);
  state.phase = 'final';
  requestFinalDecision();
}

// agreed_option_1 -> [model compose]~ -> final_decision_1
function requestFinalDecision() {
  modelStep('Advisor is writing up your decision…', async () => {
    const { final_decision } = await api('/api/final_decision', { agreed_option: state.agreedOption });
    state.finalDecision = final_decision;
    say('advisor', final_decision, { kind: 'final' });
  });
}

/** After a reload, re-issue the model step that was in flight (no human step is pending). */
function resume() {
  const s = state;
  if (s.phase === 'interview') {
    if (!s.intakeQuestion) return requestIntakeQuestion();
    if (s.activityContext.length && !s.followupQuestion && s.messages.at(-1)?.from === 'user') return requestFollowup();
  }
  if (s.phase === 'summary') return s.activitySummary ? requestOptions() : requestSummary();
  if (s.phase === 'options' && !s.activityOptions.length) return requestOptions();
  if (s.phase === 'negotiate') {
    if (!s.counterproposals.length) return requestCounterproposal();
    if (s.counterproposals.length === s.negotiationResponses.length) return requestModification();
  }
  if (s.phase === 'final' && !s.finalDecision) return requestFinalDecision();
}

// Agreement is offered once the negotiation loop has completed at least one round (per the design).
function canAgree() {
  return state.phase === 'negotiate' && state.negotiationResponses.length > 0 && !pending &&
    state.counterproposals.length === state.negotiationResponses.length + 1;
}

// ---- Rendering -----------------------------------------------------------

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}

function optionCard(o, actions = []) {
  return el('div', { class: 'card' }, el('h4', {}, o.title), el('p', {}, o.description), actions.length ? el('div', { class: 'row' }, actions) : null);
}

const PHASE_LABEL = {
  start: 'Getting started', interview: '1 · Getting to know you', summary: '2 · Summary',
  options: '3 · Options', reason: '3 · Your choice', negotiate: '4 · Negotiation', final: '5 · Decision',
};

function renderChat() {
  const chat = $('#chat');
  chat.innerHTML = '';
  if (state.phase === 'start') {
    chat.append(el('div', { class: 'welcome' },
      el('h2', {}, 'Find a physical activity plan that works for you'),
      el('p', {}, 'The advisor will ask a few questions about your current activity, goals, limitations, and routine, then suggest three options. You pick one, and together you\'ll negotiate toward a plan you both agree on.'),
      el('button', { type: 'button', onclick: requestIntakeQuestion }, 'Start conversation')));
  }
  const lastProposalIdx = state.counterproposals.length - 1;
  for (const m of state.messages) {
    const bubble = el('div', { class: `msg ${m.from} ${m.kind || ''}` }, el('div', { class: 'text' }, m.text));
    if (m.kind === 'options') {
      const isLatest = JSON.stringify(m.ref) === JSON.stringify(state.activityOptions);
      bubble.append(el('div', { class: 'cards' }, m.ref.map((o) => optionCard(o,
        state.phase === 'options' && isLatest && !pending ? [el('button', { type: 'button', onclick: () => choosePreferred(o) }, 'Choose this')] : []))));
      if (state.phase === 'options' && isLatest && !pending) {
        bubble.append(el('button', { type: 'button', class: 'ghost small', onclick: requestOptions }, '↻ Regenerate options'));
      }
    }
    if (m.kind === 'proposal') {
      const p = state.counterproposals[m.ref];
      const actions = [];
      if (m.ref === lastProposalIdx && canAgree()) {
        actions.push(el('button', { type: 'button', onclick: () => agreeOn(p, `counterproposal v${m.ref + 1}`) }, 'Agree on this plan'));
      }
      bubble.append(el('div', { class: 'cards' }, el('div', { class: 'card proposal' },
        el('span', { class: 'tag' }, `Suggestion v${m.ref + 1}`), el('h4', {}, p.title), el('p', {}, p.description),
        actions.length ? el('div', { class: 'row' }, actions) : null)));
      if (m.ref === lastProposalIdx && state.phase === 'negotiate' && !pending) {
        bubble.append(el('p', { class: 'hint' }, state.negotiationResponses.length === 0
          ? 'Tell the advisor what you think of this suggestion.'
          : 'Agree on this plan, pick an earlier version in the side panel, or keep negotiating below.'));
      }
    }
    chat.append(bubble);
  }
  if (pending) {
    chat.append(el('div', { class: 'msg advisor status' }, pending.error
      ? el('div', { class: 'error' }, `Something went wrong: ${pending.error} `, el('button', { type: 'button', class: 'small', onclick: pending.retry }, 'Retry'))
      : el('div', { class: 'typing' }, el('span', { class: 'dots' }, '•••'), ' ', pending.label)));
  }
  chat.scrollTop = chat.scrollHeight;
}

function renderComposer() {
  const form = $('#composer');
  const input = $('#composer-input');
  const placeholders = {
    interview: 'Type your answer…',
    reason: 'Explain why you prefer this option…',
    negotiate: 'Reply to the suggestion (agree, object, ask for changes)…',
  };
  const show = !pending && (
    (state.phase === 'interview' && (state.followupQuestion || (state.intakeQuestion && state.activityContext.length === 0))) ||
    state.phase === 'reason' ||
    (state.phase === 'negotiate' && state.counterproposals.length === state.negotiationResponses.length + 1));
  form.hidden = !show;
  input.placeholder = placeholders[state.phase] || '';
  if (show) input.focus();
}

function section(title, ...body) { return el('section', {}, el('h3', {}, title), ...body); }

function renderPanel() {
  const p = $('#panel');
  p.innerHTML = '';
  p.append(el('h2', {}, 'Shared state'));
  const topics = config.scripted_topics.map((t) => t.split(' (')[0]);
  const covered = state.coverage?.covered_topics?.join(' ').toLowerCase() || '';
  p.append(section('Topics',
    el('div', { class: 'chips' }, topics.map((t) => el('span', {
      class: `chip ${state.activitySummary || covered.includes(t.split(' ').pop().toLowerCase()) ? 'done' : ''}`,
    }, t)))));
  if (state.activityContext.length) {
    p.append(section(`Your answers (${state.activityContext.length})`,
      el('ol', { class: 'qa' }, state.activityContext.map((t) => el('li', {}, el('div', { class: 'q' }, t.question), el('div', {}, t.answer))))));
  }
  if (state.activitySummary) p.append(section('Summary', el('p', { class: 'pre' }, state.activitySummary)));
  if (state.preferredOption) {
    p.append(section('Your preferred option', optionCard(state.preferredOption),
      state.preferenceReason ? el('p', { class: 'reason' }, `Why: ${state.preferenceReason}`) : null));
  }
  if (state.counterproposals.length) {
    const agreeable = canAgree();
    const versions = state.counterproposals.map((c, i) => el('div', { class: `card small ${i === state.counterproposals.length - 1 ? 'current' : ''}` },
      el('span', { class: 'tag' }, `v${i + 1}${i === state.counterproposals.length - 1 ? ' · current' : ''}`),
      el('h4', {}, c.title), el('p', {}, c.description),
      state.negotiationResponses[i] ? el('p', { class: 'reason' }, `You: ${state.negotiationResponses[i]}`) : null,
      agreeable ? el('button', { type: 'button', class: 'small', onclick: () => agreeOn(c, `counterproposal v${i + 1}`) }, 'Agree on this') : null));
    const original = agreeable && state.preferredOption
      ? el('button', { type: 'button', class: 'ghost small', onclick: () => agreeOn(state.preferredOption, 'preferred option') }, `Agree on my original choice (${state.preferredOption.title})`)
      : null;
    p.append(section('Negotiation', versions, original));
  }
  if (state.agreedOption) p.append(section('Agreed option', optionCard(state.agreedOption)));
  if (state.finalDecision) p.append(section('Final decision', el('p', { class: 'pre final' }, state.finalDecision)));
}

function render() {
  $('#phase').textContent = PHASE_LABEL[state.phase] || '';
  renderChat();
  renderComposer();
  renderPanel();
}

// ---- Wiring --------------------------------------------------------------

$('#composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('#composer-input').value.trim();
  if (!text || pending) return;
  $('#composer-input').value = '';
  if (state.phase === 'interview') answerQuestion(text);
  else if (state.phase === 'reason') giveReason(text);
  else if (state.phase === 'negotiate') respondToProposal(text);
  save();
  render();
});
$('#composer-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); }
});
$('#reset-btn').addEventListener('click', () => {
  if (state.messages.length && !confirm('Start a new conversation? The current one will be cleared.')) return;
  pending = null;
  state = freshState(state.advisorPrompt);
  save();
  render();
});
$('#settings-btn').addEventListener('click', () => { $('#advisor-prompt').value = state.advisorPrompt; $('#settings').showModal(); });
$('#advisor-default').addEventListener('click', () => { $('#advisor-prompt').value = config.advisor_prompt; });
$('#settings').addEventListener('close', () => {
  if ($('#settings').returnValue === 'save' && $('#advisor-prompt').value.trim()) {
    state.advisorPrompt = $('#advisor-prompt').value.trim();
    save();
  }
});

(async function init() {
  config = await fetch('/api/config').then((r) => r.json());
  try { state = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { state = null; }
  if (!state || !state.messages) state = freshState(config.advisor_prompt);
  render();
  resume();
})();
