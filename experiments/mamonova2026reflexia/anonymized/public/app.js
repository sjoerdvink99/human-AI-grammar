// Client state is named after the design's identifiers (r1 … r15).
const $ = (id) => document.getElementById(id);

const state = {
  r1: null,          // artifact record: reader profile
  r2: [],            // artifact language*: interest phrases
  r3: [],            // artifact language*: search queries
  r4: [],            // artifact record*: retrieved facts
  r5: null,          // artifact record: story specification
  r6: '',            // artifact language: story
  r7: '',            // instruction language: illustration brief
  r8: [],            // artifact visual: SVG versions r8_1, r8_2, …
  r8Current: -1,     // which version is in use
  round: null,       // current comprehension round {r10, r11_1, first (r11_2), feedback (r12), revised (r11_3)}
  rounds: [],        // completed rounds (kept for the report)
  r13: '',           // artifact language: reading report
  chat: [],          // [{r14, r15}]
};

async function api(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: 'Bad response' }));
  if (!res.ok || data.error) throw new Error(data.error || res.statusText);
  return data;
}

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 6000);
}

async function busy(buttons, fn) {
  buttons.forEach((b) => { b.disabled = true; b.dataset.label = b.textContent; b.innerHTML = '<span class="spinner"></span> Working…'; });
  try { return await fn(); } catch (e) { toast(e.message); throw e; } finally {
    buttons.forEach((b) => { b.disabled = false; b.textContent = b.dataset.label; });
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- Process 1 ----------------

const STEPS = [
  { key: 'r2', label: 'Find interests', actor: 'tool_1 extract' },
  { key: 'r3', label: 'Make search queries', actor: 'tool_1 extract' },
  { key: 'r4', label: 'Look up real facts', actor: 'tool_2 execute' },
  { key: 'r5', label: 'Plan the story', actor: 'tool_1 compose' },
  { key: 'r6', label: 'Write the story', actor: 'model_1 generate ~' },
  { key: 'r7', label: 'Plan the picture', actor: 'model_1 expand ~' },
  { key: 'r8', label: 'Draw the picture', actor: 'model_2 generate ~' },
];
const stepStatus = {};

function renderPipeline() {
  $('pipeline').innerHTML = STEPS.map((s) => {
    const st = stepStatus[s.key] || '';
    let body = '';
    if (st === 'done') {
      if (s.key === 'r2' || s.key === 'r3') body = `<div class="chips">${state[s.key].map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>`;
      if (s.key === 'r4') body = state.r4.map((f) => `<div class="fact"><strong>${esc(f.title)}</strong>${f.url ? ` · <a href="${esc(f.url)}" target="_blank" rel="noopener">source</a>` : ''}<br>${esc(f.extract ? f.extract.slice(0, 160) + '…' : 'No facts found (' + f.source + ')')}</div>`).join('');
      if (s.key === 'r5') body = `<details><summary>Story plan</summary><pre>${esc(JSON.stringify(state.r5, null, 2))}</pre></details>`;
    }
    const icon = st === 'running' ? '<span class="spinner"></span> ' : st === 'done' ? '✓ ' : st === 'error' ? '✗ ' : '';
    return `<li class="${st}"><div class="step">${icon}${esc(s.label)}</div><div class="actor">${esc(s.actor)} → ${s.key}</div>${body}</li>`;
  }).join('');
}

async function runStep(key, fn) {
  stepStatus[key] = 'running'; renderPipeline();
  try { await fn(); stepStatus[key] = 'done'; } catch (e) { stepStatus[key] = 'error'; renderPipeline(); throw e; }
  renderPipeline();
}

async function runFrom(startKey) {
  const order = STEPS.map((s) => s.key);
  const idx = order.indexOf(startKey);
  for (const k of order.slice(idx)) stepStatus[k] = '';
  const run = {
    r2: async () => { const d = await api('/api/p1/extract-interests', { r1: state.r1 }); state.r1 = d.r1; state.r2 = d.r2; },
    r3: async () => { state.r3 = (await api('/api/p1/extract-queries', { r2: state.r2 })).r3; },
    r4: async () => { state.r4 = (await api('/api/p1/execute-search', { r3: state.r3 })).r4; },
    r5: async () => { state.r5 = (await api('/api/p1/compose', { r4: state.r4, r1: state.r1 })).r5; },
    r6: async () => { state.r6 = (await api('/api/p1/generate-story', { r5: state.r5 })).r6; resetQuestions(); renderStory(); },
    r7: async () => { state.r7 = (await api('/api/p1/expand-prompt', { r6: state.r6 })).r7; renderStory(); },
    r8: async () => {
      const { r8 } = await api('/api/p1/generate-illustration', { r7: state.r7 });
      state.r8 = [r8]; state.r8Current = 0; renderStory();
    },
  };
  for (const k of order.slice(idx)) await runStep(k, run[k]);
  $('btn-start-q').hidden = false; $('q-empty').hidden = true;
}

$('profile-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  state.r1 = Object.fromEntries(f.entries());
  state.r8 = []; state.r8Current = -1; state.r6 = ''; state.r7 = '';
  renderStory();
  busy([$('btn-create')], () => runFrom('r2')).catch(() => {});
});

$('btn-regen-story').addEventListener('click', () => busy([$('btn-regen-story'), $('btn-regen-pic')], () => runFrom('r6')).catch(() => {}));
$('btn-regen-pic').addEventListener('click', () => busy([$('btn-regen-story'), $('btn-regen-pic')], () => runFrom('r7')).catch(() => {}));

function svgUrl(svg) { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; }

function renderStory() {
  const has = !!state.r6;
  $('story').hidden = !has; $('story-empty').hidden = has;
  if (!has) return;
  const [title, ...paras] = state.r6.split(/\n\s*\n/);
  $('story-text').innerHTML = `<h3>${esc(title)}</h3>${paras.map((p) => `<p>${esc(p)}</p>`).join('')}`;
  $('brief').textContent = state.r7 || '…';
  const svg = state.r8[state.r8Current];
  // SVG rendered through <img> so any active content is inert.
  $('illustration').innerHTML = svg ? `<img alt="Illustration for the story" src="${svgUrl(svg)}">` : (stepStatus.r8 === 'running' || stepStatus.r7 === 'running' ? '<span class="spinner"></span>' : '');
  $('versions').innerHTML = state.r8.length > 1
    ? 'Versions: ' + state.r8.map((_, i) => `<button data-v="${i}" class="${i === state.r8Current ? 'current' : ''}">r8_${i + 1}</button>`).join('')
    : '';
}

$('versions').addEventListener('click', (ev) => {
  const v = ev.target.dataset?.v; if (v === undefined) return;
  state.r8Current = Number(v); renderStory();
});

// ---------------- Process 2: human specify r9, model_2 modify r8 ----------------

$('edit-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const r9 = $('edit-input').value.trim();
  if (!r9) return toast('Describe how to change the picture first.');
  const current = state.r8[state.r8Current];
  if (!current) return toast('There is no picture yet.');
  busy([ev.submitter || ev.target.querySelector('button')], async () => {
    const { r8 } = await api('/api/p2/modify-illustration', { r8: current, r9 });
    state.r8.push(r8); state.r8Current = state.r8.length - 1;  // r8_n -> r8_{n+1}, earlier versions kept
    $('edit-input').value = '';
    renderStory();
  }).catch(() => {});
});

// ---------------- Process 3: comprehension loop ----------------

function resetQuestions() {
  state.round = null; state.rounds = []; state.r13 = ''; state.chat = [];
  $('q-card').hidden = true; $('report-wrap').hidden = true; $('history-wrap').hidden = true;
  $('btn-start-q').hidden = true; $('q-empty').hidden = false;
}

function currentR8() { return state.r8[state.r8Current] || ''; }

// tool_1 select: r6 + r8 -> r10 + r11_1
async function selectNext() {
  const d = await api('/api/p3/select-question', {
    r6: state.r6, askedIds: state.rounds.map((r) => r.r10.id), topics: state.r5?.topics || [], maxQuestions: 4,
  });
  if (d.done) { state.round = null; return generateReport(); }
  state.round = { r10: d.r10, r11_1: d.r11, first: '', feedback: '', revised: '' };
  renderRound();
}

function renderRound() {
  const r = state.round;
  $('q-card').hidden = !r;
  if (!r) return;
  $('q-meta').textContent = `Question ${r.r10.number} of ${r.r10.of} · ${r.r10.kind}`;
  $('q-text').textContent = r.r10.text;
  $('answer').value = r.revised || r.first || r.r11_1;
  $('feedback').hidden = !r.feedback; $('feedback').textContent = r.feedback;
  $('btn-check').hidden = !!r.feedback;
  $('btn-revise').hidden = !r.feedback;
  $('history-wrap').hidden = state.rounds.length === 0;
  $('history').innerHTML = state.rounds.map((x) => `<li><strong>${esc(x.r10.text)}</strong><br>${esc(x.revised || x.first)}</li>`).join('');
}

$('btn-start-q').addEventListener('click', () => busy([$('btn-start-q')], async () => {
  $('btn-start-q').hidden = true; $('q-empty').hidden = true; await selectNext();
}).catch(() => {}));

// human specify r11_2, then model_1 generate r12
$('btn-check').addEventListener('click', () => {
  const r = state.round; const a = $('answer').value.trim();
  if (!a || a === r.r11_1.trim()) return toast('Write your answer first.');
  busy([$('btn-check')], async () => {
    r.first = a;
    const { r12 } = await api('/api/p3/feedback', { r6: state.r6, r8: currentR8(), r10: r.r10, r11: r.first });
    r.feedback = r12; renderRound();
    $('answer').focus();
  }).catch(() => {});
});

// human specify r11_3, then loop back: tool_1 select next question
$('btn-revise').addEventListener('click', () => {
  const r = state.round; const a = $('answer').value.trim();
  if (!a) return toast('Your revised answer is empty.');
  r.revised = a;
  state.rounds.push(r);
  busy([$('btn-revise')], selectNext).catch(() => {});
});

// model_1 generate r13 (also reachable early through "Finish")
$('btn-finish').addEventListener('click', () => {
  const r = state.round;
  if (r && r.first) { if (!r.revised) r.revised = $('answer').value.trim() !== r.first ? $('answer').value.trim() : ''; state.rounds.push(r); }
  state.round = null;
  busy([$('btn-finish')], generateReport).catch(() => {});
});

async function generateReport() {
  $('q-card').hidden = true;
  $('report-wrap').hidden = false;
  $('report').innerHTML = '<span class="spinner"></span> Writing your report…';
  try {
    const { r13 } = await api('/api/p3/report', { r6: state.r6, r8: currentR8(), rounds: state.rounds, reader: state.r1 });
    state.r13 = r13; $('report').textContent = r13;
  } catch (e) { $('report').textContent = 'Could not write the report.'; throw e; }
  renderRound();
  $('history-wrap').hidden = state.rounds.length === 0;
}

// ---------------- Process 4: human specify r14, model_1 generate r15 ----------------

$('followup-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const r14 = $('followup-input').value.trim();
  if (!r14 || !state.r13) return;
  busy([ev.target.querySelector('button')], async () => {
    const { r15 } = await api('/api/p4/answer', { r13: state.r13, r14 });
    state.chat.push({ r14, r15 }); $('followup-input').value = '';
    $('chat').innerHTML = state.chat.map((c) => `<div class="q">${esc(c.r14)}</div><div class="a">${esc(c.r15)}</div>`).join('');
  }).catch(() => {});
});

renderPipeline();
