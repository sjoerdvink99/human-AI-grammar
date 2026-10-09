// Front end: one state object whose keys are the design's identifiers.
import {
  STRATEGIES, SCORE_KEYS, DEFAULT_WEIGHTS, parseQuantity, formatNumber,
  evaluateAnalogies, rankAnalogies, composeImagePrompts,
} from './lib/tools.js';
import { Composer } from './composer.js';

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};

const state = {
  data_sentence: '',
  analogy_settings: { input_format: 'sentence', strategy: 'repetition' },
  p1: {},                    // process-1 representations by identifier (trace)
  ranking_weights: { ...DEFAULT_WEIGHTS },
  ranking_scores_2: null,
  ranked_analogies_2: [],
  chosen_id: null,
  chosen_analogy_1: '',
  chosen_analogy_2: '',
  theme_1: '',
  design_keywords_1: null,
  design_keywords_2: null,   // {category: [{text, selected}]}
  selected_keywords: [],
  image_prompts: [],
  illustration_materials: [], // {id, kind, keyword, prompt, status, svg, error}
};

const P1_STEPS = [
  ['analogy_prompt_1', 'tool compose', 'Build the prompt with few-shot examples'],
  ['analogy_objects_1', 'model_1 generate', 'Propose familiar objects'],
  ['analogy_objects_2', 'model_1 modify', 'Correct measurements'],
  ['analogy_objects_3', 'model_1 modify', 'Correct descriptions'],
  ['calculated_analogies_1', 'tool execute', 'Calculate comparisons'],
  ['analogy_sentences_1', 'tool compose', 'Fill sentence templates'],
  ['analogy_sentences_2', 'model_1 modify', 'Polish sentences'],
  ['ranking_scores_1', 'tool evaluate', 'Score similarity, familiarity, concreteness'],
  ['ranked_analogies_1', 'tool rank', 'Rank candidates'],
];
const CATEGORY_LABELS = { visual_attributes: 'Visual attributes', objects: 'Objects', backgrounds: 'Backgrounds' };

// ---------- Process 1: Generate data analogies ----------

function initProcess1() {
  const strat = $('#strategy');
  for (const [key, s] of Object.entries(STRATEGIES)) {
    strat.append(el('button', { type: 'button', 'data-value': key, class: key === state.analogy_settings.strategy ? 'on' : '' }, s.label));
  }
  bindSegmented('#strategy', (v) => { state.analogy_settings.strategy = v; updateSettingsHints(); });
  bindSegmented('#input_format', (v) => { state.analogy_settings.input_format = v; updateSettingsHints(); });
  $('#data_sentence').addEventListener('input', updateSettingsHints);
  $('#btn_generate').addEventListener('click', runProcess1);
  renderP1Steps({});
  updateSettingsHints();
}

function bindSegmented(sel, onChange) {
  $(sel).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    $(sel).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    onChange(b.dataset.value);
  });
}

function updateSettingsHints() {
  const s = state.analogy_settings;
  $('#strategy_hint').textContent = STRATEGIES[s.strategy].hint;
  const structured = s.input_format === 'structured';
  $('#structured_fields').classList.toggle('hidden', !structured);
  const q = parseQuantity($('#data_sentence').value);
  if (structured) {
    if (q && !$('#q_value').value) { $('#q_value').value = q.value; $('#q_unit').value = q.unit; }
    $('#parsed_quantity').textContent = 'The sentence is used as context; the value and unit come from the fields.';
  } else {
    $('#parsed_quantity').textContent = q
      ? `Detected quantity: ${formatNumber(q.value)} ${q.unit}. If this is wrong, switch to “Structured”.`
      : 'No number detected yet.';
  }
}

function renderP1Steps(status) {
  const list = $('#p1_steps');
  list.replaceChildren(...P1_STEPS.map(([id, actor, label]) => el('li', { class: `step ${status[id] || ''}` },
    el('span', { class: 'actor' }, actor), ' ', label, el('code', {}, id))));
}

async function runProcess1() {
  $('#p1_error').textContent = '';
  state.data_sentence = $('#data_sentence').value;
  const settings = { ...state.analogy_settings };
  if (settings.input_format === 'structured') {
    settings.value = $('#q_value').value;
    settings.unit = $('#q_unit').value;
    settings.subject = state.data_sentence;
  }
  state.analogy_settings = settings;
  state.p1 = {};
  const status = {};
  renderP1Steps(status);
  $('#p1_trace_body').replaceChildren();
  const btn = $('#btn_generate');
  btn.disabled = true;
  btn.textContent = 'Generating…';
  // Mark tool steps between model steps as running/done as their outputs arrive.
  const markDoneUpTo = (id) => {
    for (const [sid] of P1_STEPS) { status[sid] = 'done'; if (sid === id) break; }
  };
  try {
    const res = await fetch('/api/analogies', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data_sentence: state.data_sentence, analogy_settings: settings }),
    });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        const { step, data } = JSON.parse(line);
        if (step === 'error') throw new Error(data);
        if (step === 'running') { status[data] = 'running'; renderP1Steps(status); continue; }
        if (step === 'done') continue;
        state.p1[step] = data;
        markDoneUpTo(step);
        renderP1Steps(status);
        appendTrace(step, data);
      }
    }
    if (!state.p1.ranked_analogies_1) throw new Error('The pipeline ended without results.');
    startProcess2();
  } catch (e) {
    for (const k of Object.keys(status)) if (status[k] === 'running') status[k] = 'failed';
    renderP1Steps(status);
    $('#p1_error').textContent = `${e.message} — you can try again.`;
  } finally {
    btn.disabled = false;
    btn.textContent = state.p1.ranked_analogies_1 ? 'Generate again' : 'Generate analogies';
  }
}

function appendTrace(id, data) {
  const body = typeof data === 'object' && data?.analogy_prompt
    ? data.analogy_prompt
    : JSON.stringify(data, (k, v) => (k === 'calc' ? undefined : v), 2);
  $('#p1_trace_body').append(el('div', { class: 'trace-item' }, el('h4', {}, id), el('pre', {}, body)));
}

// ---------- Process 2: Rank and refine analogy ----------

function startProcess2() {
  enablePanel('#p2', 2);
  state.ranking_weights = { ...DEFAULT_WEIGHTS };
  state.chosen_id = null;
  $('#chosen_box').classList.add('hidden');
  renderWeights();
  rerank();
  document.querySelector('#p2').scrollIntoView({ behavior: 'smooth' });
}

function renderWeights() {
  const labels = {
    similarity: 'Similarity — how close the object is in magnitude',
    familiarity: 'Familiarity — how well people know the object',
    concreteness: 'Concreteness — how easy it is to picture',
  };
  $('#weights').replaceChildren(el('h3', {}, 'Ranking weights'), ...SCORE_KEYS.map((k) => {
    const out = el('output', {}, state.ranking_weights[k].toFixed(1));
    const input = el('input', {
      type: 'range', min: 0, max: 1, step: 0.1, value: state.ranking_weights[k], 'aria-label': k,
      oninput: (e) => { state.ranking_weights[k] = Number(e.target.value); out.textContent = Number(e.target.value).toFixed(1); rerank(); },
    });
    return el('label', { class: `weight w-${k}` }, el('span', {}, labels[k]), input, out);
  }));
}

/** P2.1 human specify → P2.2 tool evaluate → P2.3 tool rank */
function rerank() {
  const calculated = state.p1.calculated_analogies_1;
  state.ranking_scores_2 = evaluateAnalogies(calculated, state.analogy_settings.strategy, state.ranking_weights);
  state.ranked_analogies_2 = rankAnalogies(state.p1.analogy_sentences_2, state.ranking_scores_2, calculated);
  renderRanked();
}

function renderRanked() {
  const list = $('#ranked_list');
  list.replaceChildren(...state.ranked_analogies_2.map((r) => {
    const o = r.calc.object;
    const bars = el('div', { class: 'bars' }, ...SCORE_KEYS.map((k) => el('div', { class: `bar b-${k}`, title: `${k}: ${(r.scores[k] * 100).toFixed(0)}%` },
      el('span', { class: 'bar-label' }, k.slice(0, 3)), el('span', { class: 'bar-track' }, el('span', { class: 'bar-fill', style: `width:${(r.scores[k] * 100).toFixed(0)}%` })))));
    const sentence = state.p1.analogy_sentences_2.find((s) => s.id === r.id);
    return el('li', { class: `ranked-item ${state.chosen_id === r.id ? 'chosen' : ''}` },
      el('label', { class: 'pick' },
        el('input', { type: 'radio', name: 'analogy', value: r.id, checked: state.chosen_id === r.id, onchange: () => chooseAnalogy(r) }),
        el('span', { class: 'rank' }, `#${r.rank}`),
        el('span', { class: 'text' }, r.text)),
      el('div', { class: 'meta' },
        bars,
        el('span', { class: 'total', title: 'weighted score' }, (r.scores.total * 100).toFixed(0)),
        el('details', {}, el('summary', {}, 'details'),
          el('p', {}, el('b', {}, o.name), ` — ${formatNumber(o.value)} ${o.unit}. ${o.description}`),
          el('p', { class: 'muted' }, `ratio ${formatNumber(r.calc.ratio)} · ${r.calc.display}`),
          sentence?.polish_rejected ? el('p', { class: 'muted' }, `Template wording kept (polish rejected: ${sentence.polish_rejected}).`) : null)));
  }));
}

/** P2.4 human select → chosen_analogy_1; P2.5 human modify → chosen_analogy_2 */
function chooseAnalogy(r) {
  state.chosen_id = r.id;
  state.chosen_analogy_1 = r.text;
  state.chosen_analogy_2 = r.text;
  $('#chosen_analogy').value = r.text;
  $('#chosen_box').classList.remove('hidden');
  renderRanked();
}

function initProcess2() {
  $('#chosen_analogy').addEventListener('input', (e) => { state.chosen_analogy_2 = e.target.value; });
  $('#btn_reset_chosen').addEventListener('click', () => { state.chosen_analogy_2 = state.chosen_analogy_1; $('#chosen_analogy').value = state.chosen_analogy_1; });
  $('#btn_design').addEventListener('click', runDesign);
}

// ---------- Process 3: Design and create illustration ----------

/** P3.1 model_1 generate: chosen_analogy_2 → theme_1 + design_keywords_1 */
async function runDesign() {
  if (!state.chosen_analogy_2.trim()) { $('#p3_error').textContent = 'The chosen analogy is empty.'; return; }
  enablePanel('#p3', 3);
  document.querySelector('#p3').scrollIntoView({ behavior: 'smooth' });
  $('#p3_error').textContent = '';
  $('#p3_status').textContent = 'Interpreting the theme and recommending illustration keywords…';
  $('#p3_status').classList.add('loading');
  $('#btn_design').disabled = true;
  $('#btn_redesign').disabled = true;
  try {
    const out = await postJson('/api/design', { chosen_analogy: state.chosen_analogy_2 });
    state.theme_1 = out.theme;
    state.design_keywords_1 = out.design_keywords;
    state.design_keywords_2 = Object.fromEntries(Object.entries(out.design_keywords).map(([cat, list]) => [cat,
      list.map((text, i) => ({ text, selected: cat !== 'backgrounds' || i === 0 }))]));
    $('#theme').textContent = state.theme_1;
    $('#design_box').classList.remove('hidden');
    $('#p3_status').textContent = `Designing for: “${state.chosen_analogy_2}”`;
    renderKeywords();
  } catch (e) {
    $('#p3_error').textContent = `${e.message} — try again.`;
    $('#p3_status').textContent = '';
  } finally {
    $('#p3_status').classList.remove('loading');
    $('#btn_design').disabled = false;
    $('#btn_redesign').disabled = false;
  }
}

/** P3.2 human modify (edit/remove/add) and P3.3 human select (checkboxes) on design_keywords_2 */
function renderKeywords() {
  const groups = Object.entries(state.design_keywords_2).map(([cat, list]) => {
    const addInput = el('input', { type: 'text', placeholder: 'add keyword…' });
    const add = () => { const t = addInput.value.trim(); if (t) { list.push({ text: t, selected: true }); renderKeywords(); } };
    addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    return el('fieldset', { class: `kw-group kw-${cat}` },
      el('legend', {}, CATEGORY_LABELS[cat]),
      el('div', { class: 'chips' }, ...list.map((kw, i) => el('span', { class: `chip ${kw.selected ? 'on' : ''}` },
        el('input', { type: 'checkbox', checked: kw.selected, 'aria-label': `use ${kw.text}`, onchange: (e) => { kw.selected = e.target.checked; renderKeywords(); } }),
        el('input', { type: 'text', class: 'chip-text', value: kw.text, size: Math.max(6, kw.text.length), oninput: (e) => { kw.text = e.target.value; } }),
        el('button', { type: 'button', class: 'x', title: 'remove', onclick: () => { list.splice(i, 1); renderKeywords(); } }, '×')))),
      el('div', { class: 'add' }, addInput, el('button', { type: 'button', class: 'ghost small', onclick: add }, 'Add')));
  });
  $('#keyword_groups').replaceChildren(...groups);
}

function collectSelectedKeywords() {
  return Object.entries(state.design_keywords_2).flatMap(([category, list]) =>
    list.filter((k) => k.selected && k.text.trim()).map((k) => ({ category, text: k.text.trim() })));
}

/** P3.4 tool compose → image_prompts_1; P3.5 model_2 generate → illustration_materials_1 */
async function runMaterials() {
  $('#p3_error').textContent = '';
  state.selected_keywords = collectSelectedKeywords();
  try {
    state.image_prompts = composeImagePrompts(state.theme_1, state.selected_keywords);
  } catch (e) {
    $('#p3_error').textContent = e.message;
    return;
  }
  $('#image_prompts').replaceChildren(...state.image_prompts.map((p) => el('li', {}, el('b', {}, `${p.kind}: ${p.keyword}`), ' — ', p.prompt)));
  state.illustration_materials = state.image_prompts.map((p) => ({ ...p, status: 'pending' }));
  $('#materials_box').classList.remove('hidden');
  renderMaterials();
  await runPool(state.illustration_materials.map((m) => () => generateOne(m)), 3);
}

async function generateOne(m) {
  m.status = 'loading'; m.error = null;
  renderMaterials();
  try {
    const out = await postJson('/api/material', { image_prompt: { id: m.id, kind: m.kind, keyword: m.keyword, prompt: m.prompt } });
    m.svg = out.svg; m.status = 'ready';
  } catch (e) {
    m.status = 'failed'; m.error = e.message;
  }
  renderMaterials();
}

function renderMaterials() {
  $('#materials').replaceChildren(...state.illustration_materials.map((m) => el('figure', { class: `material ${m.status}` },
    m.status === 'ready'
      ? el('img', { src: svgDataUrl(m.svg), alt: m.keyword, class: m.kind })
      : el('div', { class: 'placeholder' }, m.status === 'failed' ? `Failed: ${m.error}` : 'Generating…'),
    el('figcaption', {}, el('span', { class: 'tag' }, m.kind), ' ', m.keyword),
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'small', disabled: m.status !== 'ready', onclick: () => composer.addImage(m) }, 'Add'),
      el('button', { type: 'button', class: 'ghost small', disabled: m.status === 'loading', onclick: () => generateOne(m) }, 'Regenerate'),
      el('button', { type: 'button', class: 'ghost small', disabled: m.status !== 'ready', onclick: () => download(`${m.kind}-${slug(m.keyword)}.svg`, new Blob([m.svg], { type: 'image/svg+xml' })) }, 'SVG')))));
}

function initProcess3() {
  $('#btn_redesign').addEventListener('click', runDesign);
  $('#btn_materials').addEventListener('click', runMaterials);
}

// ---------- helpers ----------

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function runPool(tasks, limit) {
  const queue = [...tasks];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await queue.shift()();
  }));
}

export function svgDataUrl(svg) {
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

export function download(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function enablePanel(sel, step) {
  $(sel).classList.remove('disabled');
  document.querySelectorAll('.stepper a').forEach((a) => a.classList.toggle('active', Number(a.dataset.step) === step));
}

initProcess1();
initProcess2();
initProcess3();
const composer = new Composer($('#composer'), { svgDataUrl, download, getCaption: () => state.chosen_analogy_2 });
