// Frontend: holds the design's representations as state and wires each human step to its UI affordance.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const svgImg = (svg) => `<img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}">`;

/** Application state, named after the design identifiers (without version). */
const S = {
  // P1/P2/P3/P4
  request: '', context: null, standard_vector: null, vice_vector: null, selected_context: null, alternate_context: null,
  themes: [], topic: '', topic_idea: '', image_ideation: '', paint_request: '', positive_prompt: '', negative_prompt: '',
  image: null /* {id, versions[]} */, viewVersion: null, image_caption: '', edit_instruction: '', revision_idea: '',
  editing_model: '', edit_prompt: '', advice_request: '', suggestions: [],
  // P5
  photo: null, photoDataUrl: '', photo_stats: null, photo_request: '', context_2: null, photo_description: '',
  standard_vector_2: null, vice_vector_2: null, selected_context_2: null, photo_suggestions: [], photo_topic: '',
  photo_ideation: '', photo_editing_model: '', photo_edit_prompt: '', photo_edit: null,
  // P6/P7
  preferences: null, future_request: '', future_context: null, future_selected_context: null, future_themes: [], future_topic: '', future_ideation: '',
};

// ───────── step runner with trace ─────────
async function step(endpoint, label, body = {}) {
  const li = document.createElement('li');
  li.className = 'run';
  li.textContent = `${label} … running`;
  $('trace').prepend(li);
  const t0 = performance.now();
  try {
    const r = await fetch(`/api/${endpoint}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || r.statusText);
    li.className = ''; li.textContent = `${label} ✓ ${((performance.now() - t0) / 1000).toFixed(1)}s`;
    return out;
  } catch (e) {
    li.className = 'err'; li.textContent = `${label} ✗ ${e.message}`;
    throw e;
  }
}

/** Disable a button while an async chain runs; show errors under it. */
function busy(btn, fn) {
  return async (...a) => {
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = 'Working…';
    btn.parentElement.querySelector('.error')?.remove();
    try { await fn(...a); } catch (e) {
      const p = document.createElement('p'); p.className = 'error'; p.textContent = e.message; btn.after(p);
    } finally { btn.disabled = false; btn.textContent = old; }
  };
}
const show = (id, on = true) => $(id).classList.toggle('hidden', !on);
function setLoading(viewId, msg) { const el = $(viewId); el.classList.toggle('loading', !!msg); if (msg) el.dataset.msg = msg; }

// ───────── tabs ─────────
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('active', p.id === `tab-${t.dataset.tab}`));
  if (t.dataset.tab === 'prefs') loadHistory();
}));

// ───────── shared renderers ─────────
function renderContext(el, ctx, std, vice, selected, alternate) {
  const fmt = (v) => v == null || (Array.isArray(v) && !v.length) ? '—' : typeof v === 'object' ? (Array.isArray(v) ? v.join(', ') : Object.values(v).join(' · ')) : v;
  el.innerHTML = `<table class="ctx">${Object.entries(ctx).map(([k, v]) => {
    const cls = selected && k in selected ? 'sel' : alternate && k in alternate ? 'alt' : '';
    const bars = std ? `<div class="bar std" title="standard ${std[k]}"><i style="width:${(std[k] || 0) * 100}%"></i></div><div class="bar vice" title="vice ${vice[k]}"><i style="width:${(vice[k] || 0) * 100}%"></i></div>` : '';
    return `<tr class="${cls}"><td class="k">${esc(k)}</td><td class="v" title="${esc(fmt(v))}">${esc(fmt(v))}</td><td class="bars">${bars}</td></tr>`;
  }).join('')}</table>`;
}
function renderChoices(el, items, chosen, onPick) {
  el.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.className = 'choice' + (it === chosen ? ' chosen' : '');
    const [title, ...rest] = it.split(':');
    b.innerHTML = rest.length ? `<b>${esc(title)}</b>${esc(rest.join(':').trim())}` : esc(it);
    b.addEventListener('click', () => onPick(it, b));
    el.append(b);
  }
}

// ═════════ Process 1: request → context → vectors → selection → themes ═════════
async function runProcess1() {
  S.request = $('request').value.trim();
  if (!S.request) throw new Error('Write a request first.');
  show('p1-context-card'); show('p1-themes-card', false);
  ({ context: S.context } = await step('p1/tool1_extract', '[tool_1 extract] request → context', { request: S.request }));
  renderContext($('context-view'), S.context);
  ({ standard_vector: S.standard_vector, vice_vector: S.vice_vector } = await step('p1/model1_assign', '[model_1 assign] → standard_vector + vice_vector', { request: S.request, context: S.context }));
  renderContext($('context-view'), S.context, S.standard_vector, S.vice_vector);
  const sel = await step('p1/model1_select', '[model_1 select] → selected_context + alternate_context', { request: S.request, context: S.context, standard_vector: S.standard_vector, vice_vector: S.vice_vector });
  S.selected_context = sel.selected_context; S.alternate_context = sel.alternate_context;
  renderContext($('context-view'), S.context, S.standard_vector, S.vice_vector, S.selected_context, S.alternate_context);
  $('select-reason').textContent = sel.reason;
  await generateThemes();
}
async function generateThemes() {
  show('p1-themes-card'); $('themes').innerHTML = '<p class="muted">Generating themes…</p>';
  ({ themes: S.themes } = await step('p1/model2_generate', '[model_2 generate]~ → themes*', { selected_context: S.selected_context, alternate_context: S.alternate_context }));
  renderChoices($('themes'), S.themes, null, pickTheme);
}
$('btn-themes').addEventListener('click', busy($('btn-themes'), runProcess1));
$('btn-regen-themes').addEventListener('click', busy($('btn-regen-themes'), generateThemes));

// ═════════ Process 2: [human select] topic → idea → ideation → [human specify] → prompts → image → caption ═════════
let pickBusy = false;
async function pickTheme(topic) {
  if (pickBusy) return;
  pickBusy = true;
  try {
    S.topic = topic; renderChoices($('themes'), S.themes, topic, pickTheme);
    show('p2-idea-card'); $('topic').textContent = topic;
    $('topic-idea').textContent = '…'; $('image-ideation').textContent = '…'; $('btn-paint').disabled = true;
    ({ topic_idea: S.topic_idea } = await step('p2/model2_expand', '[model_2 expand]~ topic → topic_idea', { topic }));
    $('topic-idea').textContent = S.topic_idea;
    ({ image_ideation: S.image_ideation } = await step('p2/model3_expand', '[model_3 expand]~ → image_ideation', { topic_idea: S.topic_idea }));
    $('image-ideation').textContent = S.image_ideation;
    $('paint-request').focus();
  } catch (e) { $('image-ideation').textContent = `Error: ${e.message}`; } finally { pickBusy = false; $('btn-paint').disabled = false; }
}
async function paint() {
  if (!S.image_ideation) throw new Error('Pick a theme first.');
  S.paint_request = $('paint-request').value.trim();
  const pr = await step('p2/model4_translate', '[model_4 translate]~ → positive_prompt + negative_prompt', { image_ideation: S.image_ideation, paint_request: S.paint_request });
  S.positive_prompt = pr.positive_prompt; S.negative_prompt = pr.negative_prompt;
  show('p2-prompts-card'); $('positive-prompt').textContent = S.positive_prompt; $('negative-prompt').textContent = S.negative_prompt || '—';
  setLoading('image-view', 'Painting… (model_6 generate)');
  try {
    ({ image: S.image } = await step('p2/model6_generate', '[model_6 generate]~ → image', { positive_prompt: S.positive_prompt, negative_prompt: S.negative_prompt }));
  } finally { setLoading('image-view', null); }
  S.viewVersion = null; S.image_caption = ''; renderImage();
  await caption();
  show('p3-card'); show('p4-card');
}
async function caption() {
  $('image-caption').textContent = 'Captioning…';
  ({ image_caption: S.image_caption } = await step('p2/model8_translate', '[model_8 translate]~ image → image_caption', { image_id: S.image.id }));
  S.image.versions.at(-1).caption = S.image_caption;
  renderImage();
}
$('btn-paint').addEventListener('click', busy($('btn-paint'), paint));

function renderImage() {
  if (!S.image) return;
  const vs = S.image.versions;
  const cur = vs.find((v) => v.version === S.viewVersion) || vs.at(-1);
  const el = $('image-view'); el.classList.remove('empty'); el.innerHTML = svgImg(cur.svg);
  $('image-caption').textContent = cur.caption || '';
  const isLatest = cur === vs.at(-1);
  $('versions').innerHTML = vs.length < 2 ? '' : vs.map((v) => `<button class="v ${v === cur ? 'current' : ''}" data-v="${v.version}" title="${esc(v.via)}">${svgImg(v.svg)}v${v.version}</button>`).join('')
    + (isLatest ? '' : `<button class="restore" id="btn-restore">Restore v${cur.version}</button>`);
  $('versions').querySelectorAll('.v').forEach((b) => b.addEventListener('click', () => { S.viewVersion = Number(b.dataset.v); renderImage(); }));
  $('btn-restore')?.addEventListener('click', busy($('btn-restore'), async () => {
    ({ image: S.image } = await step('p3/revert', `revert image → v${cur.version}`, { image_id: S.image.id, version: cur.version }));
    S.viewVersion = null; renderImage();
  }));
}

// ═════════ Process 3: edit loop on image_1 ═════════
async function edit() {
  S.edit_instruction = $('edit-instruction').value.trim();
  if (!S.edit_instruction) throw new Error('Describe the edit first.');
  S.viewVersion = null; renderImage();
  const tr = $('edit-trace'); tr.innerHTML = '';
  const row = (label, html) => { const d = document.createElement('div'); d.className = 'row'; d.innerHTML = `<label>${label}</label>${html}`; tr.append(d); };
  ({ revision_idea: S.revision_idea } = await step('p3/model3_expand', '[model_3 expand]~ → revision_idea', { image_id: S.image.id, edit_instruction: S.edit_instruction }));
  row('Revision idea <small>model_3 expand</small>', `<div class="prose small">${esc(S.revision_idea)}</div>`);
  const sel = await step('p3/model4_select', '[model_4 select] → editing_model', { revision_idea: S.revision_idea });
  S.editing_model = sel.editing_model;
  row('Editing model <small>model_4 select</small>', `<span class="pill" title="${esc(sel.reason)}">${esc(S.editing_model)}</span>`);
  ({ edit_prompt: S.edit_prompt } = await step('p3/model4_translate', '[model_4 translate]~ → edit_prompt', { revision_idea: S.revision_idea, editing_model: S.editing_model }));
  row('Edit prompt <small>model_4 translate</small>', `<div class="prose small">${esc(S.edit_prompt)}</div>`);
  setLoading('image-view', `Editing… (model_7 modify · ${S.editing_model})`);
  try {
    ({ image: S.image } = await step('p3/model7_modify', '[model_7 modify]~ → image (new version)', { image_id: S.image.id, editing_model: S.editing_model, edit_prompt: S.edit_prompt }));
  } finally { setLoading('image-view', null); }
  renderImage();
  $('edit-instruction').value = ''; $('edit-instruction').placeholder = 'Refine again…';
}
$('btn-edit').addEventListener('click', busy($('btn-edit'), edit));

// ═════════ Process 4: advice ═════════
async function advice() {
  S.advice_request = $('advice-request').value.trim();
  if (!S.advice_request) throw new Error('Ask a question first.');
  const cur = S.image.versions.at(-1);
  ({ suggestions: S.suggestions } = await step('p4/model3_generate', '[model_3 generate]~ → suggestions*', { image_id: S.image.id, image_caption: cur.caption || S.image_caption, advice_request: S.advice_request }));
  $('suggestions').innerHTML = S.suggestions.map((s) => `<li>${esc(s)}</li>`).join('');
}
$('btn-advice').addEventListener('click', busy($('btn-advice'), advice));

// ═════════ Process 5: photo ═════════
$('photo-file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  S.photoDataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
  S.photo_stats = await photoStats(S.photoDataUrl);
  S.photo = null; S.photo_edit = null;
  $('photo-view').classList.remove('empty'); $('photo-view').innerHTML = `<img alt="" src="${S.photoDataUrl}">`;
  $('photo-edit-view').innerHTML = '—'; $('photo-edit-view').classList.add('empty');
});
/** Browser-side measurement passed to tool_1 extract (deterministic). */
function photoStats(url) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = 32; c.height = 32;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, 32, 32);
      const d = g.getImageData(0, 0, 32, 32).data; const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; }
      res({ width: img.naturalWidth, height: img.naturalHeight, avg_color: sum.map((s) => s / (d.length / 4)) });
    };
    img.src = url;
  });
}
async function runProcess5() {
  if (!S.photoDataUrl) throw new Error('Choose a photo first.');
  S.photo_request = $('photo-request').value.trim();
  if (!S.photo_request) throw new Error('Say what you want to do with the photo.');
  if (!S.photo) ({ photo: S.photo } = await step('p5/upload', 'upload photo', { data_url: S.photoDataUrl }));
  show('p5-context-card'); show('p5-suggestions-card', false); show('p5-ideation-card', false);
  $('photo-description').textContent = '…';
  ({ context: S.context_2 } = await step('p5/tool1_extract', '[tool_1 extract] → context_2', { photo: S.photo, photo_request: S.photo_request, photo_stats: S.photo_stats }));
  renderContext($('photo-context-view'), S.context_2);
  ({ photo_description: S.photo_description } = await step('p5/model8_translate', '[model_8 translate]~ photo → photo_description', { photo: S.photo }));
  $('photo-description').textContent = S.photo_description;
  const v = await step('p5/model1_assign', '[model_1 assign] → standard_vector_2 + vice_vector_2', { photo_request: S.photo_request, context: S.context_2, photo_description: S.photo_description });
  S.standard_vector_2 = v.standard_vector; S.vice_vector_2 = v.vice_vector;
  renderContext($('photo-context-view'), S.context_2, S.standard_vector_2, S.vice_vector_2);
  ({ selected_context: S.selected_context_2 } = await step('p5/model1_select', '[model_1 select] → selected_context_2', { photo_request: S.photo_request, context: S.context_2, standard_vector: S.standard_vector_2, vice_vector: S.vice_vector_2, photo_description: S.photo_description }));
  renderContext($('photo-context-view'), S.context_2, S.standard_vector_2, S.vice_vector_2, S.selected_context_2);
  show('p5-suggestions-card'); $('photo-suggestions').innerHTML = '<p class="muted">Generating…</p>';
  ({ photo_suggestions: S.photo_suggestions } = await step('p5/model2_generate', '[model_2 generate]~ → photo_suggestions*', { selected_context: S.selected_context_2, photo_description: S.photo_description }));
  renderChoices($('photo-suggestions'), S.photo_suggestions, null, pickPhotoTopic);
}
let photoBusy = false;
async function pickPhotoTopic(topic) {
  if (photoBusy) return;
  photoBusy = true;
  try {
    S.photo_topic = topic; renderChoices($('photo-suggestions'), S.photo_suggestions, topic, pickPhotoTopic);
    show('p5-ideation-card');
    for (const id of ['photo-ideation', 'photo-editing-model', 'photo-edit-prompt']) $(id).textContent = '…';
    ({ photo_ideation: S.photo_ideation } = await step('p5/model3_expand', '[model_3 expand]~ → photo_ideation', { photo: S.photo, photo_topic: topic }));
    $('photo-ideation').textContent = S.photo_ideation;
    ({ editing_model: S.photo_editing_model } = await step('p5/model4_select', '[model_4 select] → photo_editing_model', { photo_ideation: S.photo_ideation }));
    $('photo-editing-model').textContent = S.photo_editing_model;
    ({ photo_edit_prompt: S.photo_edit_prompt } = await step('p5/model4_translate', '[model_4 translate]~ → photo_edit_prompt', { photo_ideation: S.photo_ideation, photo_editing_model: S.photo_editing_model }));
    $('photo-edit-prompt').textContent = S.photo_edit_prompt;
    setLoading('photo-edit-view', 'Editing… (model_7 modify)');
    try {
      ({ photo_edit: S.photo_edit } = await step('p5/model7_modify', '[model_7 modify]~ → photo_edit', { photo: S.photo, width: S.photo_stats.width, height: S.photo_stats.height, photo_editing_model: S.photo_editing_model, photo_edit_prompt: S.photo_edit_prompt }));
    } finally { setLoading('photo-edit-view', null); }
    $('photo-edit-view').classList.remove('empty'); $('photo-edit-view').innerHTML = svgImg(S.photo_edit.svg);
  } catch (e) { $('photo-edit-view').textContent = `Error: ${e.message}`; } finally { photoBusy = false; }
}
$('btn-photo').addEventListener('click', busy($('btn-photo'), runProcess5));

// ═════════ Process 6: conversation_history → preferences ═════════
async function loadHistory() {
  const h = await step('p6/history', 'load conversation_history');
  $('history').textContent = h.conversation_history || '(empty — use Create or Photo first)';
  $('history-count').textContent = `${h.entries} entries`;
  if (h.preferences) { S.preferences = h.preferences; renderPreferences(); }
}
function renderPreferences() {
  const p = S.preferences;
  $('preferences').classList.remove('muted');
  $('preferences').innerHTML = `<dl>${['favorite_subjects', 'styles', 'palettes', 'moods', 'dislikes'].map((k) =>
    `<dt>${k.replace('_', ' ')}</dt><dd>${(p[k] || []).map((x) => `<span class="chip">${esc(x)}</span>`).join('') || '<span class="muted">—</span>'}</dd>`).join('')}
    <dt>notes</dt><dd>${esc(p.notes)}</dd></dl>`;
}
$('btn-learn').addEventListener('click', busy($('btn-learn'), async () => {
  ({ preferences: S.preferences } = await step('p6/model5_extract', '[model_5 extract]~ conversation_history → preferences'));
  renderPreferences();
}));

// ═════════ Process 7: preferences + future_request → themes → ideation ═════════
async function runProcess7() {
  S.future_request = $('future-request').value.trim();
  if (!S.future_request) throw new Error('Write a request first.');
  show('future-ideation-wrap', false); $('future-themes').innerHTML = '';
  const x = await step('p7/tool1_extract', '[tool_1 extract] → future_context', { future_request: S.future_request });
  S.preferences = x.preferences; S.future_context = x.future_context; renderPreferences();
  const sel = await step('p7/model1_select', '[model_1 select] → future_selected_context', { preferences: S.preferences, future_request: S.future_request, future_context: S.future_context });
  S.future_selected_context = sel.future_selected_context;
  $('future-selected').textContent = `Using: ${Object.keys(S.future_selected_context).join(', ')} — ${sel.reason}`;
  ({ future_themes: S.future_themes } = await step('p7/model2_generate', '[model_2 generate]~ → future_themes*', { future_selected_context: S.future_selected_context }));
  renderChoices($('future-themes'), S.future_themes, null, pickFutureTopic);
}
let futureBusy = false;
async function pickFutureTopic(topic) {
  if (futureBusy) return;
  futureBusy = true;
  try {
    S.future_topic = topic; renderChoices($('future-themes'), S.future_themes, topic, pickFutureTopic);
    show('future-ideation-wrap'); $('future-topic').textContent = topic; $('future-ideation').textContent = '…';
    ({ future_ideation: S.future_ideation } = await step('p7/model3_expand', '[model_3 expand]~ → future_ideation', { preferences: S.preferences, future_topic: topic }));
    $('future-ideation').textContent = S.future_ideation;
  } catch (e) { $('future-ideation').textContent = `Error: ${e.message}`; } finally { futureBusy = false; }
}
$('btn-future').addEventListener('click', busy($('btn-future'), runProcess7));
