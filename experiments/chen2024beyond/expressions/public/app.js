// System X frontend. State keys are named after the design's identifiers; versions are kept.
import {
  DEFAULT_SETTINGS, DEFAULT_FEW_SHOT_EXAMPLES, DEFAULT_WEIGHTS, METRIC_LABELS,
  composeAnalogyPrompt, executeAnalogies, composeSentences, evaluateAnalogies, rankAnalogies, composeImagePrompts,
} from '/shared/tools.js';

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  // process 1
  data_sentence: 'The Amazon rainforest lost about 11,568 square kilometres of forest in 2022.',
  analogy_settings: { ...DEFAULT_SETTINGS },
  few_shot_examples: [...DEFAULT_FEW_SHOT_EXAMPLES],
  analogy_prompt: '',
  analogy_objects: /** @type {Record<number, any[]>} */ ({}),
  calculated_analogies: /** @type {any[]} */ ([]),
  analogy_sentences: /** @type {Record<number, any[]>} */ ({}),
  ranking_scores: /** @type {Record<number, any[]>} */ ({}),
  ranked_analogies: /** @type {Record<number, any[]>} */ ({}),
  // process 2
  ranking_weights: { ...DEFAULT_WEIGHTS },
  selected_id: /** @type {string|null} */ (null),
  chosen_analogy: /** @type {Record<number, string>} */ ({}),
  // process 3
  theme: '',
  design_keywords: /** @type {Record<number, any>} */ ({}),
  selected_keywords: /** @type {Set<string>} */ (new Set()),
  image_prompts: /** @type {string[]} */ ([]),
  illustration_materials: /** @type {{prompt: string, status: string, title?: string, svg?: string, error?: string}[]} */ ([]),
  illustration: /** @type {any[]} */ ([]),
};

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json.result;
}

/* ───────────────────────── Process 1 ───────────────────────── */

function renderInputs() {
  /** @type {HTMLTextAreaElement} */ ($('#data-sentence')).value = state.data_sentence;
  for (const [k, v] of Object.entries(state.analogy_settings)) {
    const el = /** @type {HTMLInputElement} */ (document.querySelector(`#settings [name="${k}"]`));
    if (el) el.value = String(v);
  }
  renderFewShot();
}

function renderFewShot() {
  const ul = $('#few-shot');
  ul.innerHTML = '';
  state.few_shot_examples.forEach((ex, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<textarea rows="2">${esc(ex)}</textarea><button class="ghost" title="Remove">×</button>`;
    li.querySelector('textarea').addEventListener('input', (e) => (state.few_shot_examples[i] = /** @type {HTMLTextAreaElement} */ (e.target).value));
    li.querySelector('button').addEventListener('click', () => { state.few_shot_examples.splice(i, 1); renderFewShot(); });
    ul.appendChild(li);
  });
}

function readInputs() {
  state.data_sentence = /** @type {HTMLTextAreaElement} */ ($('#data-sentence')).value.trim();
  const s = state.analogy_settings;
  const get = (n) => /** @type {HTMLInputElement} */ (document.querySelector(`#settings [name="${n}"]`)).value;
  s.audience = get('audience') || DEFAULT_SETTINGS.audience;
  s.count = Math.max(1, Math.min(15, Number(get('count')) || DEFAULT_SETTINGS.count));
  s.domains = get('domains');
  s.analogyStyle = get('analogyStyle');
  s.locale = get('locale') || DEFAULT_SETTINGS.locale;
}

const P1_STEPS = [
  { key: 'compose', actor: 'tool', op: 'compose', out: 'analogy_prompt_1' },
  { key: 'generate', actor: 'model_1', op: 'generate', out: 'analogy_objects_1*' },
  { key: 'verify', actor: 'model_1', op: 'modify', out: 'analogy_objects_2* (fact-checked)' },
  { key: 'align', actor: 'model_1', op: 'modify', out: 'analogy_objects_3* (common units)' },
  { key: 'execute', actor: 'tool', op: 'execute', out: 'calculated_analogies_1*' },
  { key: 'sentences', actor: 'tool', op: 'compose', out: 'analogy_sentences_1*' },
  { key: 'polish', actor: 'model_1', op: 'modify', out: 'analogy_sentences_2*' },
  { key: 'evaluate', actor: 'tool', op: 'evaluate', out: 'ranking_scores_1*' },
  { key: 'rank', actor: 'tool', op: 'rank', out: 'ranked_analogies_1*' },
];

function renderSteps(statuses, bodies) {
  const ol = $('#p1-steps');
  ol.innerHTML = '';
  P1_STEPS.forEach((st) => {
    const status = statuses[st.key] || 'pending';
    const li = document.createElement('li');
    const cls = st.actor.startsWith('model') ? 'model' : st.actor;
    li.innerHTML = `<details ${status === 'error' ? 'open' : ''}><summary>
        <span class="actor ${cls}">[${st.actor} ${st.op}]${st.actor.startsWith('model') ? '~' : ''}</span>
        <span>→ ${esc(st.out)}</span>
        <span class="status ${status}">${status === 'running' ? '<span class="spinner"></span> running' : status}</span>
      </summary><div class="body">${bodies[st.key] || ''}</div></details>`;
    ol.appendChild(li);
  });
}

function objectsTable(objs, prev) {
  if (!objs?.length) return '<em>none</em>';
  const cols = ['object', 'dimension', 'target_value', 'target_unit', 'object_value', 'object_unit', 'familiarity', 'source_note', 'base_unit', 'target_base', 'object_base']
    .filter((c) => objs.some((o) => o[c] !== undefined));
  const prevById = new Map((prev || []).map((o) => [o.id, o]));
  return `<table><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>${objs.map((o) => {
    const p = prevById.get(o.id);
    return `<tr>${cols.map((c) => `<td class="${p && p[c] !== undefined && p[c] !== o[c] ? 'changed' : ''}" title="${p && p[c] !== o[c] && p[c] !== undefined ? `was: ${esc(p[c])}` : ''}">${esc(o[c] ?? '')}</td>`).join('')}</tr>`;
  }).join('')}</table>`;
}

async function runProcess1() {
  readInputs();
  if (!state.data_sentence) return alert('Enter a data sentence first.');
  const btn = /** @type {HTMLButtonElement} */ ($('#run-p1'));
  btn.disabled = true;
  const statuses = {}; const bodies = {};
  const step = async (key, fn) => {
    statuses[key] = 'running'; renderSteps(statuses, bodies);
    try { bodies[key] = await fn(); statuses[key] = 'done'; }
    catch (e) { statuses[key] = 'error'; bodies[key] = `<pre>${esc(e.message)}</pre>`; renderSteps(statuses, bodies); throw e; }
    renderSteps(statuses, bodies);
  };
  try {
    await step('compose', async () => {
      state.analogy_prompt = composeAnalogyPrompt(state.data_sentence, state.analogy_settings, state.few_shot_examples);
      return `<pre>${esc(state.analogy_prompt)}</pre>`;
    });
    await step('generate', async () => {
      state.analogy_objects = { 1: await api('/api/p1/generate-objects', { analogy_prompt: state.analogy_prompt }) };
      return objectsTable(state.analogy_objects[1]);
    });
    await step('verify', async () => {
      state.analogy_objects[2] = await api('/api/p1/verify-objects', { analogy_objects: state.analogy_objects[1] });
      return objectsTable(state.analogy_objects[2], state.analogy_objects[1]) + '<p class="hint">Highlighted cells were corrected by the model (hover for the earlier value).</p>';
    });
    await step('align', async () => {
      state.analogy_objects[3] = await api('/api/p1/align-units', { analogy_objects: state.analogy_objects[2] });
      return objectsTable(state.analogy_objects[3]);
    });
    await step('execute', async () => {
      state.calculated_analogies = executeAnalogies(state.analogy_objects[3]);
      if (!state.calculated_analogies.length) throw new Error('No analogy could be calculated.');
      return `<table><tr><th>object</th><th>ratio</th><th>display</th></tr>${state.calculated_analogies.map((c) =>
        `<tr><td>${esc(c.object)}</td><td>${c.ratio.toPrecision(4)}</td><td>${esc(c.ratio_display)}</td></tr>`).join('')}</table>`;
    });
    await step('sentences', async () => {
      state.analogy_sentences = { 1: composeSentences(state.calculated_analogies) };
      return `<ul>${state.analogy_sentences[1].map((s) => `<li>${esc(s.sentence)}</li>`).join('')}</ul>`;
    });
    await step('polish', async () => {
      state.analogy_sentences[2] = await api('/api/p1/polish-sentences', {
        analogy_sentences: state.analogy_sentences[1], calculated_analogies: state.calculated_analogies, analogy_settings: state.analogy_settings,
      });
      return `<ul>${state.analogy_sentences[2].map((s) => `<li>${esc(s.sentence)}${s.rejected ? ' <span class="rejected">(rewrite rejected: number changed — kept template)</span>' : ''}</li>`).join('')}</ul>`;
    });
    await step('evaluate', async () => {
      state.ranking_scores = { 1: evaluateAnalogies(state.analogy_sentences[2], state.calculated_analogies, DEFAULT_WEIGHTS) };
      return `<pre>${esc(JSON.stringify(state.ranking_scores[1].map((s) => ({ id: s.id, total: +s.total.toFixed(3) })), null, 0))}</pre>`;
    });
    await step('rank', async () => {
      state.ranked_analogies = { 1: rankAnalogies(state.analogy_sentences[2], state.ranking_scores[1]) };
      return `<ol>${state.ranked_analogies[1].map((r) => `<li>${esc(r.sentence)}</li>`).join('')}</ol>`;
    });
    startProcess2();
  } catch (e) {
    console.error(e);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Regenerate analogies';
  }
}

/* ───────────────────────── Process 2 ───────────────────────── */

function startProcess2() {
  $('#p2').classList.remove('disabled');
  state.ranking_weights = { ...DEFAULT_WEIGHTS };
  state.selected_id = null;
  state.chosen_analogy = {};
  $('#chosen-box').classList.add('hidden');
  renderWeights();
  rerank();
  $('#p2').scrollIntoView({ behavior: 'smooth' });
}

function renderWeights() {
  const box = $('#weights');
  box.innerHTML = '';
  for (const k of Object.keys(METRIC_LABELS)) {
    const div = document.createElement('div');
    div.className = 'weight';
    div.innerHTML = `<label>${METRIC_LABELS[k]} <output>${state.ranking_weights[k].toFixed(2)}</output></label>
      <input type="range" min="0" max="1" step="0.05" value="${state.ranking_weights[k]}" />`;
    const input = /** @type {HTMLInputElement} */ (div.querySelector('input'));
    input.addEventListener('input', () => {
      // P2.1 [human specify] -> ranking_weights_1
      state.ranking_weights[k] = Number(input.value);
      /** @type {HTMLOutputElement} */ (div.querySelector('output')).value = Number(input.value).toFixed(2);
      rerank();
    });
    box.appendChild(div);
  }
}

function rerank() {
  // P2.2 [tool evaluate] ranked_analogies_1 + ranking_weights_1 -> ranking_scores_2
  const r1 = state.ranked_analogies[1];
  state.ranking_scores[2] = evaluateAnalogies(r1, state.calculated_analogies, state.ranking_weights);
  // P2.3 [tool rank] -> ranked_analogies_2
  state.ranked_analogies[2] = rankAnalogies(r1, state.ranking_scores[2]);
  renderRanked();
}

function renderRanked() {
  const prevRank = new Map(state.ranked_analogies[1].map((r) => [r.id, r.rank]));
  const ol = $('#ranked');
  ol.innerHTML = '';
  for (const r of state.ranked_analogies[2]) {
    const delta = (prevRank.get(r.id) ?? r.rank) - r.rank;
    const li = document.createElement('li');
    if (r.id === state.selected_id) li.classList.add('selected');
    const bars = Object.keys(METRIC_LABELS).map((k) =>
      `<div class="bar"><span>${METRIC_LABELS[k]}</span><span class="track"><span class="fill" style="width:${Math.round(r.score.metrics[k] * 100)}%"></span></span></div>`).join('');
    li.innerHTML = `<div class="rank">${r.rank}${delta ? `<span class="move ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '▲' : '▼'}${Math.abs(delta)}</span>` : ''}</div>
      <div>${esc(r.sentence)}</div>
      <div class="bars">${bars}<div class="bar total"><span>Total ${(r.score.total * 100).toFixed(0)}</span><span class="track"><span class="fill" style="width:${Math.round(r.score.total * 100)}%"></span></span></div></div>`;
    li.addEventListener('click', () => selectAnalogy(r));
    ol.appendChild(li);
  }
}

function selectAnalogy(r) {
  // P2.4 [human select] ranked_analogies_2 -> chosen_analogy_1
  state.selected_id = r.id;
  state.chosen_analogy = { 1: r.sentence };
  /** @type {HTMLTextAreaElement} */ ($('#chosen')).value = r.sentence;
  $('#chosen-box').classList.remove('hidden');
  renderRanked();
}

function commitChosen() {
  // P2.5 [human modify] chosen_analogy_1 -> chosen_analogy_2
  const text = /** @type {HTMLTextAreaElement} */ ($('#chosen')).value.trim();
  if (!text) return;
  state.chosen_analogy[2] = text;
  $('#committed-analogy').textContent = text;
  $('#p3').classList.remove('disabled');
  ['#theme-box', '#prompts-box', '#materials-box', '#composer-box'].forEach((s) => $(s).classList.add('hidden'));
  $('#p3').scrollIntoView({ behavior: 'smooth' });
}

/* ───────────────────────── Process 3 ───────────────────────── */

async function runTheme() {
  const btn = /** @type {HTMLButtonElement} */ ($('#run-theme'));
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Generating theme…';
  try {
    // P3.1 [model_1 generate]~ chosen_analogy_2 -> theme_1 + design_keywords_1
    const out = await api('/api/p3/theme', { chosen_analogy: state.chosen_analogy[2] });
    state.theme = out.theme;
    state.design_keywords = { 1: out.keywords, 2: structuredClone(out.keywords) };
    state.selected_keywords = new Set([...out.keywords.subjects.slice(0, 3), ...out.keywords.styles.slice(0, 1), ...out.keywords.colors.slice(0, 1)]);
    $('#theme').textContent = state.theme;
    $('#theme-box').classList.remove('hidden');
    ['#prompts-box', '#materials-box'].forEach((s) => $(s).classList.add('hidden'));
    renderKeywords();
  } catch (e) {
    alert(`Theme generation failed: ${e.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Regenerate theme & keywords';
  }
}

function renderKeywords() {
  const kw = state.design_keywords[2];
  const box = $('#keywords');
  box.innerHTML = '';
  for (const group of /** @type {const} */ (['subjects', 'styles', 'colors', 'composition'])) {
    const div = document.createElement('div');
    div.className = 'kw-group';
    div.innerHTML = `<h4>${group}</h4><div class="chips"></div>`;
    const chips = div.querySelector('.chips');
    kw[group].forEach((k, i) => {
      const chip = document.createElement('span');
      chip.className = `chip ${state.selected_keywords.has(k) ? 'on' : ''}`;
      chip.innerHTML = `${esc(k)}<button class="x" title="Remove keyword">×</button>`;
      // P3.3 [human select] -> selected_keywords_1
      chip.addEventListener('click', () => {
        state.selected_keywords.has(k) ? state.selected_keywords.delete(k) : state.selected_keywords.add(k);
        renderKeywords();
      });
      // P3.2 [human modify] design_keywords_1 -> design_keywords_2 (remove)
      chip.querySelector('.x').addEventListener('click', (e) => {
        e.stopPropagation();
        kw[group].splice(i, 1);
        state.selected_keywords.delete(k);
        renderKeywords();
      });
      chips.appendChild(chip);
    });
    const input = document.createElement('input');
    input.placeholder = `+ add ${group.replace(/s$/, '')}`;
    // P3.2 [human modify] (add)
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !input.value.trim()) return;
      const v = input.value.trim();
      if (!kw[group].includes(v)) kw[group].push(v);
      state.selected_keywords.add(v);
      renderKeywords();
    });
    chips.appendChild(input);
    box.appendChild(div);
  }
}

function composePrompts() {
  // P3.4 [tool compose] selected_keywords_1 -> image_prompts_1
  const selected = [...state.selected_keywords].filter((k) => Object.values(state.design_keywords[2]).some((l) => l.includes(k)));
  state.image_prompts = composeImagePrompts(state.theme, state.design_keywords[2], selected);
  $('#image-prompts').innerHTML = state.image_prompts.map((p) => `<li>${esc(p)}</li>`).join('');
  $('#prompts-box').classList.remove('hidden');
}

async function runMaterials() {
  const btn = /** @type {HTMLButtonElement} */ ($('#run-materials'));
  btn.disabled = true;
  state.illustration_materials = state.image_prompts.map((prompt) => ({ prompt, status: 'loading' }));
  $('#materials-box').classList.remove('hidden');
  $('#composer-box').classList.remove('hidden');
  renderMaterials();
  await Promise.all(state.illustration_materials.map((_, i) => generateMaterial(i)));
  btn.disabled = false;
  btn.textContent = 'Regenerate all materials';
}

async function generateMaterial(i) {
  // P3.5 [model_2 generate]~ image_prompts_1 -> illustration_materials_1
  const m = state.illustration_materials[i];
  m.status = 'loading'; renderMaterials();
  try {
    const out = await api('/api/p3/material', { image_prompt: m.prompt });
    Object.assign(m, { status: 'done', title: out.title, svg: out.svg, error: undefined });
  } catch (e) {
    Object.assign(m, { status: 'error', error: e.message });
  }
  renderMaterials();
}

const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function renderMaterials() {
  const box = $('#materials');
  box.innerHTML = '';
  state.illustration_materials.forEach((m, i) => {
    const div = document.createElement('div');
    div.className = `material ${m.status === 'error' ? 'error' : ''}`;
    const thumb = m.status === 'done' ? `<img alt="${esc(m.title)}" src="${svgUrl(m.svg)}" />`
      : m.status === 'loading' ? '<span class="spinner"></span>' : `<span>${esc(m.error || 'failed')}</span>`;
    div.innerHTML = `<div class="thumb" title="${esc(m.prompt)}">${thumb}</div>
      <div class="row"><span>${esc(m.title || '…')}</span><button class="ghost" ${m.status === 'loading' ? 'disabled' : ''}>↻</button></div>`;
    if (m.status === 'done') div.querySelector('.thumb').addEventListener('click', () => addItem({ type: 'image', svg: m.svg }));
    div.querySelector('button').addEventListener('click', () => generateMaterial(i));
    box.appendChild(div);
  });
}

/* Composer — P3.6 [human compose] illustration_materials_1 -> illustration_1 */
let selectedItem = null;
let nextId = 1;

function addItem(partial) {
  const item = { id: nextId++, x: 60 + Math.random() * 300, y: 40 + Math.random() * 200, size: partial.type === 'caption' ? 420 : 180, rot: 0, ...partial };
  state.illustration.push(item);
  selectedItem = item.id;
  renderStage();
}

function renderStage() {
  const stage = $('#stage');
  stage.style.background = /** @type {HTMLInputElement} */ ($('#bg')).value;
  stage.innerHTML = '';
  for (const it of state.illustration) {
    const el = document.createElement('div');
    el.className = `item ${it.type === 'caption' ? 'caption' : ''} ${it.id === selectedItem ? 'selected' : ''}`;
    Object.assign(el.style, { left: `${it.x}px`, top: `${it.y}px`, width: `${it.size}px`, transform: `rotate(${it.rot}deg)` });
    if (it.type === 'image') { el.style.height = `${it.size}px`; el.innerHTML = `<img src="${svgUrl(it.svg)}" alt="" />`; }
    else {
      el.textContent = it.text;
      el.addEventListener('dblclick', () => { el.contentEditable = 'true'; el.focus(); });
      el.addEventListener('blur', () => { el.contentEditable = 'false'; it.text = el.textContent; });
    }
    el.addEventListener('pointerdown', (e) => {
      if (el.isContentEditable) return;
      selectedItem = it.id;
      stage.querySelectorAll('.item').forEach((n) => n.classList.remove('selected'));
      el.classList.add('selected');
      syncControls();
      const sx = e.clientX - it.x, sy = e.clientY - it.y;
      el.setPointerCapture(e.pointerId);
      const move = (ev) => { it.x = ev.clientX - sx; it.y = ev.clientY - sy; el.style.left = `${it.x}px`; el.style.top = `${it.y}px`; };
      const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    });
    stage.appendChild(el);
  }
  syncControls();
}

function syncControls() {
  const it = state.illustration.find((i) => i.id === selectedItem);
  $('#item-controls').classList.toggle('hidden', !it);
  if (!it) return;
  /** @type {HTMLInputElement} */ ($('#ctl-size')).value = String(it.size);
  /** @type {HTMLInputElement} */ ($('#ctl-rot')).value = String(it.rot);
}

function updateSelected(fn) {
  const idx = state.illustration.findIndex((i) => i.id === selectedItem);
  if (idx < 0) return;
  fn(state.illustration[idx], idx);
  renderStage();
}

async function exportPng() {
  const W = 800, H = 500;
  const canvas = document.createElement('canvas');
  canvas.width = W * 2; canvas.height = H * 2;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.scale(2, 2);
  ctx.fillStyle = /** @type {HTMLInputElement} */ ($('#bg')).value;
  ctx.fillRect(0, 0, W, H);
  for (const it of state.illustration) {
    ctx.save();
    if (it.type === 'image') {
      const img = new Image();
      img.src = svgUrl(it.svg);
      await img.decode().catch(() => null);
      ctx.translate(it.x + it.size / 2, it.y + it.size / 2);
      ctx.rotate((it.rot * Math.PI) / 180);
      ctx.drawImage(img, -it.size / 2, -it.size / 2, it.size, it.size);
    } else {
      ctx.font = '600 22px Georgia, serif';
      ctx.fillStyle = '#222';
      const lines = wrap(ctx, it.text, it.size - 12);
      const h = lines.length * 28.6 + 12;
      ctx.translate(it.x + it.size / 2, it.y + h / 2);
      ctx.rotate((it.rot * Math.PI) / 180);
      lines.forEach((l, i) => ctx.fillText(l, -it.size / 2 + 6, -h / 2 + 6 + 22 + i * 28.6));
    }
    ctx.restore();
  }
  const a = document.createElement('a');
  a.download = 'illustration.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
}

function wrap(ctx, text, width) {
  const words = text.split(/\s+/); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > width && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function exportSession() {
  const data = { ...state, selected_keywords: [...state.selected_keywords] };
  const a = document.createElement('a');
  a.download = 'system-x-session.json';
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.click();
}

/* ───────────────────────── Wiring ───────────────────────── */

renderInputs();
renderSteps({}, {});
$('#add-example').addEventListener('click', () => { state.few_shot_examples.push(''); renderFewShot(); });
$('#run-p1').addEventListener('click', runProcess1);
$('#reset-weights').addEventListener('click', () => { state.ranking_weights = { ...DEFAULT_WEIGHTS }; renderWeights(); rerank(); });
$('#revert-chosen').addEventListener('click', () => { /** @type {HTMLTextAreaElement} */ ($('#chosen')).value = state.chosen_analogy[1] || ''; });
$('#commit-chosen').addEventListener('click', commitChosen);
$('#run-theme').addEventListener('click', runTheme);
$('#compose-prompts').addEventListener('click', composePrompts);
$('#run-materials').addEventListener('click', runMaterials);
$('#add-caption').addEventListener('click', () => addItem({ type: 'caption', text: state.chosen_analogy[2] || '' }));
$('#bg').addEventListener('input', renderStage);
$('#ctl-size').addEventListener('input', (e) => updateSelected((it) => (it.size = Number(/** @type {HTMLInputElement} */ (e.target).value))));
$('#ctl-rot').addEventListener('input', (e) => updateSelected((it) => (it.rot = Number(/** @type {HTMLInputElement} */ (e.target).value))));
$('#ctl-front').addEventListener('click', () => updateSelected((it, i) => { state.illustration.splice(i, 1); state.illustration.push(it); }));
$('#ctl-back').addEventListener('click', () => updateSelected((it, i) => { state.illustration.splice(i, 1); state.illustration.unshift(it); }));
$('#ctl-delete').addEventListener('click', () => updateSelected((_, i) => { state.illustration.splice(i, 1); selectedItem = null; }));
$('#export-png').addEventListener('click', exportPng);
$('#export-session').addEventListener('click', exportSession);
