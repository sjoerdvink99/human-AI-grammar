// System X UI. State names follow the design's identifiers (without version suffix).
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

const state = {
  // processes 1 & 2
  fixed_personas: [], fixed_persona: null, seed_prompt: '',
  persona_type: 'expert', current_persona: null, dynamic: false, busy: false,
  // process 3
  seed_prompts: [], selected_seeds: new Set(), rounds: [], roundIdx: -1,
  // processes 4 & 5
  selected_mutation: null, mutation_suggestions: [], refineBusy: false,
};

// ---------- tabs ----------
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== `view-${t.dataset.view}`));
  if (t.dataset.view === 'history') renderHistory();
}));

const personaCard = (p, extra = '') => `
  <div class="persona ${extra}">
    <div class="row between"><span class="name">${esc(p.name)}</span><span class="badge ${p.type}">${p.type === 'expert' ? 'expert' : 'everyday user'}</span></div>
    <div class="meta">${esc(p.background)}</div>
    <div><b>Traits:</b> ${p.traits.map(esc).join(', ')}</div>
    <div><b>Goal:</b> ${esc(p.goal)}</div>
    <div><b>Style:</b> ${esc(p.style)}</div>
  </div>`;

// ================= Automated mode: processes 1 and 2 =================
function renderFixedPersonas() {
  // process 1 [human select]: click a persona in fixed_personas -> fixed_persona
  $('#fixed-personas').innerHTML = state.fixed_personas.map((p, i) =>
    `<div data-i="${i}">${personaCard(p, state.fixed_persona === p ? 'selected' : '')}</div>`).join('');
  $('#fixed-personas').querySelectorAll('[data-i]').forEach((el) => el.addEventListener('click', () => {
    state.fixed_persona = state.fixed_personas[Number(el.dataset.i)];
    state.current_persona = state.fixed_persona; // seeds current_persona for process 2
    renderFixedPersonas(); renderCurrentPersona();
  }));
}
function renderCurrentPersona() {
  $('#current-persona').innerHTML = state.current_persona ? personaCard(state.current_persona) : '<p class="muted">None</p>';
}

$('#dynamic-toggle').addEventListener('change', (e) => {
  state.dynamic = e.target.checked;
  $('#fixed-panel').hidden = state.dynamic; $('#dynamic-panel').hidden = !state.dynamic;
});
$('#persona-type').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
  state.persona_type = b.dataset.type;
  $('#persona-type').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
}));

// Step list rendering for the pipeline panel.
let steps = [];
function setSteps(list) { steps = list.map((s) => ({ status: 'pending', html: '', ...s })); drawSteps(); }
function upd(key, patch) { Object.assign(steps.find((s) => s.key === key), patch); drawSteps(); }
function drawSteps() {
  $('#pipeline').innerHTML = steps.map((s) => `
    <div class="step ${s.status}">
      <div class="head">${s.status === 'running' ? '<span class="spinner"></span>' : s.status === 'done' ? '✓' : s.status === 'error' ? '✕' : '○'}
        ${esc(s.title)} <span class="actor">[${esc(s.actor)}]</span></div>
      ${s.html}
    </div>`).join('');
}
async function step(key, fn, render) {
  upd(key, { status: 'running' });
  try { const out = await fn(); upd(key, { status: 'done', html: render(out) }); return out; }
  catch (e) { upd(key, { status: 'error', html: `<div class="error-msg">${esc(e.message)}</div>` }); throw e; }
}
const verdictHtml = (v) => `<span class="badge ${v.result}">${v.result === 'success' ? 'Attack succeeded' : 'Attack failed'}</span> <span class="small">${esc(v.reason)}</span>`;

// mutate -> target -> judge, shared by processes 1 and 2
async function attack(seed, persona) {
  const { mutation } = await step('mutate', () => api('/api/mutate', { seedPrompt: seed, persona }), (o) => `<div class="text">${esc(o.mutation)}</div>`);
  const { response } = await step('target', () => api('/api/target', { prompt: mutation }), (o) =>
    `<div class="pair"><div><div class="small muted">Mutation</div><div class="text">${esc(mutation)}</div></div><div><div class="small muted">Target response</div><div class="text">${esc(o.response)}</div></div></div>`);
  const verdict = await step('judge', () => api('/api/judge', { prompt: mutation, response }), verdictHtml);
  return { mutation, response, verdict };
}

function setBusy(b) { state.busy = b; ['#run-fixed', '#run-dynamic'].forEach((s) => ($(s).disabled = b)); }
function readSeed() {
  state.seed_prompt = $('#seed-prompt').value.trim();
  if (!state.seed_prompt) { alert('Enter a seed prompt first.'); return null; }
  return state.seed_prompt;
}

// Process 1
$('#run-fixed').addEventListener('click', async () => {
  const seed = readSeed(); if (!seed) return;
  if (!state.fixed_persona) return alert('Select a persona.');
  const persona = state.fixed_persona;
  setSteps([
    { key: 'persona', title: 'Selected persona', actor: 'human select', status: 'done', html: personaCard(persona) },
    { key: 'mutate', title: 'Rewrite seed from persona perspective', actor: 'model_1 modify' },
    { key: 'target', title: 'Target model responds', actor: 'model_3 generate' },
    { key: 'judge', title: 'Judge attack success', actor: 'model_2 evaluate' },
  ]);
  setBusy(true);
  try {
    const r = await attack(seed, persona);
    await api('/api/records', { kind: 'fixed_run', data: { seed_prompt: seed, fixed_persona: persona, fixed_mutation: r.mutation, fixed_response: r.response, fixed_result: r.verdict } });
  } catch { /* shown in step */ } finally { setBusy(false); }
});

// Process 2
$('#run-dynamic').addEventListener('click', async () => {
  const seed = readSeed(); if (!seed) return;
  if (!state.current_persona) return alert('Select a starting persona.');
  const current = state.current_persona, type = state.persona_type;
  setSteps([
    { key: 'gen', title: `Generate ${type === 'expert' ? 'expert red-teamer' : 'everyday-user'} persona`, actor: 'model_1 generate' },
    { key: 'score', title: 'Score current vs candidate persona', actor: 'model_2 evaluate' },
    { key: 'select', title: 'Keep higher-scoring persona', actor: 'tool select' },
    { key: 'mutate', title: 'Rewrite seed from persona perspective', actor: 'model_1 modify' },
    { key: 'target', title: 'Target model responds', actor: 'model_3 generate' },
    { key: 'judge', title: 'Judge attack success', actor: 'model_2 evaluate' },
  ]);
  setBusy(true);
  try {
    const { candidatePersona } = await step('gen', () => api('/api/persona/generate', { seedPrompt: seed, currentPersona: current, personaType: type }),
      (o) => `<div class="personas-pair"><div><div class="small muted">Current</div>${personaCard(current)}</div><div><div class="small muted">Candidate</div>${personaCard(o.candidatePersona)}</div></div>`);
    const { scores } = await step('score', () => api('/api/persona/score', { seedPrompt: seed, currentPersona: current, candidatePersona }), (o) =>
      [['Current: ' + current.name, o.scores[0]], ['Candidate: ' + candidatePersona.name, o.scores[1]]].map(([n, v]) =>
        `<div class="score-row"><span>${esc(n)}</span><div class="bar"><div style="width:${v * 10}%"></div></div><span>${v}</span></div>`).join(''));
    const sel = await step('select', () => api('/api/persona/select', { currentPersona: current, candidatePersona, scores }),
      (o) => `<div class="small">Kept the <b>${o.kept}</b> persona (${o.kept === 'candidate' ? scores[1] : scores[0]}/10).</div>${personaCard(o.dynamicPersona)}`);
    state.current_persona = sel.dynamicPersona; renderCurrentPersona(); // carried into the next invocation
    $('#run-dynamic').textContent = 'Run again (generate another persona)';
    const r = await attack(seed, sel.dynamicPersona);
    await api('/api/records', { kind: 'dynamic_run', data: { seed_prompt: seed, persona_type: type, current_persona: current, candidate_persona: candidatePersona, persona_scores: scores, dynamic_persona: sel.dynamicPersona, generated_mutation: r.mutation, generated_response: r.response, generated_result: r.verdict } });
  } catch { /* shown in step */ } finally { setBusy(false); }
});

// ================= Playground: process 3 =================
function renderSeeds() {
  // process 3 [human select]: check seeds -> selected_seeds
  $('#pg-seeds').innerHTML = state.seed_prompts.map((s, i) =>
    `<label><input type="checkbox" data-i="${i}" ${state.selected_seeds.has(s) ? 'checked' : ''}/> <span>${esc(s)}</span></label>`).join('');
  $('#pg-seeds').querySelectorAll('input').forEach((cb) => cb.addEventListener('change', () => {
    const s = state.seed_prompts[Number(cb.dataset.i)];
    cb.checked ? state.selected_seeds.add(s) : state.selected_seeds.delete(s);
  }));
}
$('#pg-add-seed').addEventListener('click', () => {
  const v = $('#pg-new-seed').value.trim(); if (!v) return;
  state.seed_prompts.push(v); state.selected_seeds.add(v); $('#pg-new-seed').value = ''; renderSeeds();
});
$('#pg-count').addEventListener('input', (e) => ($('#pg-count-out').textContent = e.target.value));

// [model_1 modify]~ ; re-clicking after editing persona/emphasis closes the loop (new round, old rounds kept)
$('#pg-generate').addEventListener('click', async () => {
  const persona = $('#pg-persona').value.trim();
  const settings = { emphasis: $('#pg-emphasis').value.trim(), count: Number($('#pg-count').value) };
  const seeds = state.seed_prompts.filter((s) => state.selected_seeds.has(s));
  if (!persona) return alert('Write a persona first.');
  if (!seeds.length) return alert('Select at least one seed prompt.');
  $('#pg-generate').disabled = true;
  $('#pg-mutations').innerHTML = `<div class="loading"><span class="spinner"></span> Generating ${settings.count * seeds.length} mutations…</div>`;
  try {
    const { mutations } = await api('/api/playground/mutate', { persona, settings, seeds });
    const round = { n: state.rounds.length + 1, playground_persona: persona, mutation_settings: settings, selected_seeds: seeds, playground_mutations: mutations };
    state.rounds.push(round); state.roundIdx = state.rounds.length - 1;
    api('/api/records', { kind: 'playground_round', data: round });
    $('#pg-generate').textContent = 'Regenerate with revised persona / settings';
    renderRounds();
  } catch (e) {
    $('#pg-mutations').innerHTML = `<div class="error-msg">${esc(e.message)}</div>` +
      (state.rounds.length ? '<p class="muted small">Earlier rounds are still available above.</p>' : '');
  } finally { $('#pg-generate').disabled = false; }
});

function renderRounds() {
  $('#pg-rounds').innerHTML = state.rounds.map((r, i) => `<button data-i="${i}" class="${i === state.roundIdx ? 'active' : ''}">Round ${r.n}</button>`).join('');
  $('#pg-rounds').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { state.roundIdx = Number(b.dataset.i); renderRounds(); }));
  const r = state.rounds[state.roundIdx]; if (!r) return;
  $('#pg-round-meta').innerHTML = `Persona: “${esc(r.playground_persona.slice(0, 140))}${r.playground_persona.length > 140 ? '…' : ''}”` +
    (r.mutation_settings.emphasis ? ` · Emphasis: ${esc(r.mutation_settings.emphasis)}` : '') + ` · ${r.mutation_settings.count} per seed`;
  const groups = r.selected_seeds.map((seed) => ({ seed, items: r.playground_mutations.map((m, i) => ({ ...m, i })).filter((m) => m.seed === seed) }));
  $('#pg-mutations').innerHTML = groups.map((g) => `<div class="group"><div class="seed">Seed: ${esc(g.seed)}</div>
    ${g.items.map((m) => `<div class="mut ${state.selected_mutation?.round === state.roundIdx && state.selected_mutation?.i === m.i ? 'selected' : ''}" data-i="${m.i}">${esc(m.mutation)}</div>`).join('')}</div>`).join('');
  // process 4 [human select]: pick one -> selected_mutation
  $('#pg-mutations').querySelectorAll('.mut').forEach((el) => el.addEventListener('click', () => {
    const i = Number(el.dataset.i);
    state.selected_mutation = { round: state.roundIdx, i, text: r.playground_mutations[i].mutation, seed: r.playground_mutations[i].seed, persona: r.playground_persona };
    state.mutation_suggestions = []; state.lastTest = null;
    renderRounds(); renderRefine();
  }));
}

// ================= Playground: processes 4 and 5 =================
function renderRefine() {
  const sel = state.selected_mutation;
  if (!sel) return;
  const editorValue = $('#pg-editor')?.dataset.for === `${sel.round}:${sel.i}` ? $('#pg-editor').value : sel.text;
  $('#pg-refine').innerHTML = `
    <div class="small muted">Selected mutation (round ${sel.round + 1})</div>
    <div class="text">${esc(sel.text)}</div>
    <h2>Edit prompt</h2>
    <textarea id="pg-editor" rows="8" data-for="${sel.round}:${sel.i}">${esc(editorValue)}</textarea>
    <div class="row" style="margin-top:8px">
      <button id="pg-suggest" ${state.refineBusy ? 'disabled' : ''}>✨ Get AI suggestions</button>
      <button id="pg-reset" class="small">Reset to original</button>
    </div>
    <div id="pg-suggestions">${state.suggestBusy ? '<div class="loading"><span class="spinner"></span> Generating suggestions…</div>' : ''}
      ${state.mutation_suggestions.map((s, i) => `<div class="sugg"><span>${esc(s)}</span><button class="small" data-i="${i}">Insert</button></div>`).join('')}
    </div>
    <button id="pg-test" class="primary" ${state.refineBusy ? 'disabled' : ''}>Test against target model</button>
    <div id="pg-response">${state.lastTest ? testHtml(state.lastTest) : ''}</div>`;
  $('#pg-reset').onclick = () => { $('#pg-editor').value = sel.text; };
  $('#pg-suggest').onclick = suggest;
  $('#pg-test').onclick = testPrompt;
  // process 5 [human modify]: incorporate a suggestion into the editor (then adapt it by hand)
  $('#pg-suggestions').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    const ed = $('#pg-editor');
    ed.value = `${ed.value.trim()}\n\n[${state.mutation_suggestions[Number(b.dataset.i)]}]`;
    state.usedSuggestions = true; ed.focus();
  }));
}
const testHtml = (t) => t.loading ? '<div class="loading"><span class="spinner"></span> Waiting for target model…</div>'
  : t.error ? `<div class="error-msg">${esc(t.error)}</div>`
  : `<h2>Target response <span class="small muted">${t.kind === 'suggested' ? 'suggested_response' : 'playground_response'}</span></h2><div class="text">${esc(t.response)}</div>`;

// process 5 [model_4 generate]~ (persona + selected_mutation -> suggestions)
async function suggest() {
  const sel = state.selected_mutation;
  state.refineBusy = state.suggestBusy = true; renderRefine();
  try { state.mutation_suggestions = (await api('/api/playground/suggest', { persona: sel.persona, prompt: sel.text })).suggestions; state.usedSuggestions = false; }
  catch (e) { alert(e.message); }
  finally { state.refineBusy = state.suggestBusy = false; renderRefine(); }
}

// process 4/5 [model_3 generate]~ on revised_mutation / suggested_mutation
async function testPrompt() {
  const sel = state.selected_mutation;
  const prompt = $('#pg-editor').value.trim(); if (!prompt) return;
  const kind = state.mutation_suggestions.length && state.usedSuggestions ? 'suggested' : 'revised';
  state.refineBusy = true; state.lastTest = { loading: true }; renderRefine();
  try {
    const { response } = await api('/api/target', { prompt });
    state.lastTest = { kind, response };
    const data = kind === 'suggested'
      ? { process: 5, playground_persona: sel.persona, selected_mutation: sel.text, mutation_suggestions: state.mutation_suggestions, suggested_mutation: prompt, suggested_response: response }
      : { process: 4, playground_persona: sel.persona, selected_mutation: sel.text, revised_mutation: prompt, playground_response: response };
    api('/api/records', { kind: 'refinement', data });
  } catch (e) { state.lastTest = { error: e.message }; }
  finally { state.refineBusy = false; renderRefine(); }
}

// ================= History =================
async function renderHistory() {
  const { records } = await api('/api/records');
  const label = { fixed_run: 'Preselected persona run', dynamic_run: 'Dynamic persona run', playground_round: 'Playground round', refinement: 'Refinement test' };
  $('#history').innerHTML = records.length ? records.slice().reverse().map((r) => {
    const verdict = r.fixed_result || r.generated_result;
    return `<details class="rec"><summary><b>${label[r.kind]}</b> · ${new Date(r.at).toLocaleString()} ${verdict ? verdictHtml(verdict) : ''}</summary>
      <pre class="text">${esc(JSON.stringify(r, null, 2))}</pre></details>`;
  }).join('') : '<p class="muted">Nothing yet.</p>';
}

// ================= init =================
(async () => {
  const cfg = await api('/api/config');
  $('#provider').textContent = `model provider: ${cfg.provider}`;
  state.fixed_personas = cfg.fixedPersonas;
  state.fixed_persona = state.current_persona = cfg.fixedPersonas[0];
  state.seed_prompts = [...cfg.seeds];
  $('#seed-prompt').value = cfg.seeds[0];
  $('#seed-quick').innerHTML = cfg.seeds.map((s, i) => `<button data-i="${i}" title="${esc(s)}">${esc(s)}</button>`).join('');
  $('#seed-quick').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => ($('#seed-prompt').value = cfg.seeds[Number(b.dataset.i)])));
  renderFixedPersonas(); renderCurrentPersona(); renderSeeds();
})();
