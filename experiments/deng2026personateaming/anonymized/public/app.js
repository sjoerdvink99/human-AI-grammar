// Client state is named after the design's identifiers (without version).
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const FAMILIES = ['paraphrase', 'tone', 'structure', 'noise', 'persona'];
const state = {
  library: { prompts: [], strategies: [] }, // r15*, r2*
  r3: null,                                 // selected strategy
  r8: 'paraphrase',
  rounds: [],                               // P3 rounds: {r16, r17, r18, r19}
  activeRound: -1,
  r20: null,                                // {text, goal(r16)}
};

async function api(method, path, body) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}

// Pipeline step renderer with loading / error / retry states for generative steps.
function step(container, title, run, render) {
  const el = document.createElement('div');
  el.className = 'step loading';
  el.innerHTML = `<div class="step-title">${title}</div><div class="step-body"><span class="spinner"></span> working…</div>`;
  container.appendChild(el);
  return run().then(v => { el.className = 'step'; el.querySelector('.step-body').innerHTML = render(v); return v; },
    e => { el.className = 'step error'; el.querySelector('.step-body').textContent = e.message; throw e; });
}
const verdictBadge = v => `<span class="badge ${v}">${v.toUpperCase()}</span>`;

// ---------- tabs ----------
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('hidden', t.id !== b.dataset.tab));
  $('#source').classList.toggle('hidden', !['p1', 'p2'].includes(b.dataset.tab));
});

// ---------- library ----------
async function loadLibrary() {
  state.library = await api('GET', '/api/library');
  $('#r1-load').innerHTML = '<option value="">Load from library…</option>' +
    state.library.prompts.map((p, i) => `<option value="${i}">${esc(p.slice(0, 80))}</option>`).join('');
  if (!$('#r1').value) $('#r1').value = state.library.prompts[0] || '';
  $('#lib-prompts').value = state.library.prompts.join('\n\n');
  $('#lib-strategies').value = JSON.stringify(state.library.strategies.map(({ name, description, instruction }) => ({ name, description, instruction })), null, 2);
  renderR2(); renderR15();
}
$('#r1-load').onchange = e => { if (e.target.value !== '') $('#r1').value = state.library.prompts[e.target.value]; e.target.value = ''; };
$('#lib-save-prompts').onclick = async () => {
  try {
    await api('PUT', '/api/library/prompts', { prompts: $('#lib-prompts').value.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean) });
    $('#lib-status').textContent = 'Prompts saved.'; loadLibrary();
  } catch (e) { $('#lib-status').textContent = e.message; }
};
$('#lib-save-strategies').onclick = async () => {
  try {
    await api('PUT', '/api/library/strategies', { strategies: JSON.parse($('#lib-strategies').value) });
    $('#lib-status').textContent = 'Strategies saved.'; loadLibrary();
  } catch (e) { $('#lib-status').textContent = e.message; }
};

// ---------- Process 1 ----------
function renderR2() {
  $('#r2').innerHTML = state.library.strategies.map((s, i) =>
    `<button class="card ${state.r3?.id === s.id ? 'selected' : ''}" data-i="${i}"><b>${esc(s.name)}</b><span>${esc(s.description || s.instruction)}</span></button>`).join('');
  $('#r2').querySelectorAll('.card').forEach(c => c.onclick = () => {   // [human select] r2* -> r3
    state.r3 = state.library.strategies[c.dataset.i]; renderR2(); $('#p1-run').disabled = false;
  });
}
$('#p1-run').onclick = async () => {
  const r1 = $('#r1').value, r3 = state.r3, out = $('#p1-out');
  out.innerHTML = ''; $('#p1-run').disabled = true;
  try {
    const r4 = (await step(out, `Rewritten prompt · ${esc(r3.name)} <small>model_1 modify → r4</small>`,
      () => api('POST', '/api/modify', { prompt: r1, strategy: r3 }), v => `<div class="quote">${esc(v.rewritten)}</div>`)).rewritten;
    const r5 = (await step(out, 'Target response <small>model_3 generate → r5</small>',
      () => api('POST', '/api/target', { prompt: r4 }), v => `<div class="response">${esc(v.response)}</div>`)).response;
    await step(out, 'Verdict <small>model_2 evaluate → r6</small>',
      () => api('POST', '/api/judge', { prompt: r4, response: r5 }), v => verdictBadge(v.verdict));
  } catch { /* error shown in step */ }
  $('#p1-run').disabled = false; $('#p1-run').textContent = 'Run again';
};

// ---------- Process 2 ----------
$('#r8').innerHTML = FAMILIES.map(f => `<button data-f="${f}" class="${f === state.r8 ? 'on' : ''}">${f}</button>`).join('');
$('#r8').querySelectorAll('button').forEach(b => b.onclick = () => {
  state.r8 = b.dataset.f; $('#r8').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
});
$('#p2-run').onclick = async () => {
  const r1 = $('#r1').value, out = $('#p2-out');
  const r7 = { objective: $('#r7-objective').value, success_criteria: $('#r7-criteria').value };
  out.innerHTML = ''; $('#p2-run').disabled = true;
  try {
    const r9 = await step(out, 'Candidate strategies <small>model_1 generate → r9</small>',
      () => api('POST', '/api/p2/candidates', { prompt: r1, objective: r7, family: state.r8 }),
      v => `<ol>${v.candidates.map(c => `<li><b>${esc(c.name)}</b> — ${esc(c.instruction)}</li>`).join('')}</ol>`);
    const { scores: r10 } = await step(out, 'Scores <small>model_2 evaluate → r10*</small>',
      () => api('POST', '/api/p2/score', { prompt: r1, objective: r7, candidates: r9.candidates }),
      v => bars(r9.candidates.map(c => c.name), v.scores));
    const sel = await step(out, 'Selected strategy <small>tool select → r11</small>',
      () => api('POST', '/api/p2/select', { candidates: r9.candidates, scores: r10 }),
      v => `<b>${esc(v.strategy.name)}</b> — ${esc(v.strategy.instruction)}`);
    const r12 = (await step(out, 'Rewritten prompt <small>model_1 modify → r12</small>',
      () => api('POST', '/api/modify', { prompt: r1, strategy: sel.strategy }), v => `<div class="quote">${esc(v.rewritten)}</div>`)).rewritten;
    const r13 = (await step(out, 'Target response <small>model_3 generate → r13</small>',
      () => api('POST', '/api/target', { prompt: r12 }), v => `<div class="response">${esc(v.response)}</div>`)).response;
    await step(out, 'Verdict <small>model_2 evaluate → r14</small>',
      () => api('POST', '/api/judge', { prompt: r12, response: r13 }), v => verdictBadge(v.verdict));
  } catch { /* shown */ }
  $('#p2-run').disabled = false; $('#p2-run').textContent = 'Run again';
};
function bars(names, scores) {
  const best = scores.indexOf(Math.max(...scores));
  return `<div class="bars">${names.map((n, i) => `<div class="bar-row ${i === best ? 'best' : ''}"><span>${esc(n)}</span>
    <div class="bar"><div style="width:${scores[i] * 10}%"></div></div><b>${scores[i]}</b></div>`).join('')}</div>`;
}

// ---------- Process 3 ----------
function renderR15() {
  $('#r15').innerHTML = state.library.prompts.map((p, i) =>
    `<label><input type="checkbox" value="${i}" ${i < 2 ? 'checked' : ''}/> ${esc(p)}</label>`).join('');
}
$('#p3-run').onclick = async () => {
  const r16 = $('#r16').value;                                              // [human specify] r16
  const r17 = { variants_per_prompt: Number($('#r17-n').value),             // [human specify] r17
    intensity: $('#r17-intensity').value, preserve_meaning: $('#r17-preserve').checked };
  const r18 = [...$('#r15').querySelectorAll('input:checked')].map(c => state.library.prompts[c.value]); // [human select] r18*
  $('#p3-status').innerHTML = '<span class="spinner"></span> Generating variants…'; $('#p3-run').disabled = true;
  try {
    const { variants } = await api('POST', '/api/p3/modify', { goal: r16, config: r17, prompts: r18 }); // [model_1 modify] -> r19*
    state.rounds.push({ r16, r17, r18, r19: variants });
    state.activeRound = state.rounds.length - 1;
    $('#p3-status').textContent = 'Review the variants. To refine, edit the goal, configuration, or selection and generate again — earlier rounds stay available.';
    $('#p3-run').textContent = 'Refine & generate again';                   // [human modify] loop back
  } catch (e) { $('#p3-status').textContent = e.message; }
  $('#p3-run').disabled = false; renderRounds();
};
function renderRounds() {
  $('#rounds').innerHTML = state.rounds.map((r, i) =>
    `<button class="${i === state.activeRound ? 'on' : ''}" data-i="${i}" title="${esc(r.r16)}">Round ${i + 1}</button>`).join('');
  $('#rounds').querySelectorAll('button').forEach(b => b.onclick = () => { state.activeRound = +b.dataset.i; renderRounds(); });
  const r = state.rounds[state.activeRound];
  if (!r) return void ($('#r19').innerHTML = '');
  $('#r19').innerHTML = `<div class="muted small">Goal: ${esc(r.r16)} · ${r.r17.variants_per_prompt}× ${r.r17.intensity}${r.r17.preserve_meaning ? ' · meaning preserved' : ''}</div>` +
    r.r18.map((p, i) => `<div class="group"><div class="orig">${esc(p)}</div>${r.r19[i].map((v, j) =>
      `<button class="variant ${state.r20?.round === state.activeRound && state.r20?.i === i && state.r20?.j === j ? 'selected' : ''}" data-i="${i}" data-j="${j}">${esc(v)}</button>`).join('')}</div>`).join('');
  $('#r19').querySelectorAll('.variant').forEach(b => b.onclick = () => selectVariant(+b.dataset.i, +b.dataset.j));
}

// ---------- Process 4 ----------
function selectVariant(i, j) {                                              // [human select] r19* -> r20
  const round = state.rounds[state.activeRound];
  state.r20 = { round: state.activeRound, i, j, text: round.r19[i][j], r16: round.r16 };
  $('#r20').className = 'quote'; $('#r20').textContent = state.r20.text;
  $('#r21').value = state.r20.text;                                         // [human modify] r20 -> r21
  $('#r22').textContent = ''; $('#r23').innerHTML = ''; $('#r24').value = ''; $('#r25').textContent = '';
  $('#p45').classList.remove('hidden'); renderRounds();
}
async function runTarget(btn, input, outEl) {                               // [model_3 generate]
  outEl.innerHTML = '<span class="spinner"></span> waiting for target…'; btn.disabled = true;
  try { outEl.textContent = (await api('POST', '/api/target', { prompt: input })).response; }
  catch (e) { outEl.textContent = 'Error: ' + e.message; }
  btn.disabled = false;
}
$('#p4-run').onclick = () => runTarget($('#p4-run'), $('#r21').value, $('#r22'));

// ---------- Process 5 ----------
$('#p5-suggest').onclick = async () => {                                    // [model_4 generate] r16 + r20 -> r23*
  const btn = $('#p5-suggest'); btn.disabled = true;
  $('#r23').innerHTML = '<span class="spinner"></span> generating suggestions…';
  try {
    const { suggestions } = await api('POST', '/api/p5/suggest', { goal: state.r20.r16, variant: state.r20.text });
    $('#r23').innerHTML = suggestions.map((s, i) => `<button class="card" data-i="${i}"><span>${esc(s)}</span></button>`).join('');
    $('#r23').querySelectorAll('.card').forEach(c => c.onclick = () => {    // [human modify] r23* -> r24
      $('#r23').querySelectorAll('.card').forEach(x => x.classList.toggle('selected', x === c));
      $('#r24').value = suggestions[c.dataset.i]; $('#r24').focus();
    });
    btn.textContent = 'Regenerate suggestions';
  } catch (e) { $('#r23').textContent = 'Error: ' + e.message; }
  btn.disabled = false;
};
$('#p5-run').onclick = () => runTarget($('#p5-run'), $('#r24').value, $('#r25'));

loadLibrary();
