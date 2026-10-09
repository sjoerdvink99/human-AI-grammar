// Client for the Diaolou Heritage Studio. State names follow design.json identifiers.
const $ = id => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
};
async function api(url, body) {
  const res = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const svgUrl = svg => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));

// ---------------- shared state ----------------
const state = {
  content: null,           // heritage_knowledge, heritage_taxonomy, historical_scenes, authenticity_rules, diaolou_rendering
  section: null,           // section_1
  sectionContent: null,    // section_content_1
  highlightTaxon: null,
  sceneSettings: { theme: 'reconstruction', style: 'watercolour', timeOfDay: 'dawn', weather: 'clear' },
  idea: '',
  categoryDescriptions: [],
  draftPrompt: '',
  prompt: '',              // current accepted-by-guardrails prompt (prompt_1)
  promptVersions: [],      // history of prompt_1 / prompt_2 versions
  synthesisRequest: null,
  images: [],              // images_1 (current round)
  selectedImage: null,
  rounds: [],              // earlier rounds (loop in Process 3)
  busy: false,
};

// ---------------- module tabs ----------------
$('moduleTabs').addEventListener('click', e => {
  const btn = e.target.closest('button'); if (!btn) return;
  document.querySelectorAll('#moduleTabs button').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.module').forEach(m => m.classList.toggle('hidden', m.id !== btn.dataset.module));
  if (btn.dataset.module === 'saved') loadSaved();
});

// =====================================================================
// Process 1 — Explore Heritage Knowledge
// =====================================================================
function renderTaxonomy() {
  const node = n => {
    const label = h('span', { class: 'taxon' + (state.highlightTaxon === n.id ? ' on' : ''), title: n.description, onclick: ev => { ev.stopPropagation(); ev.preventDefault(); state.highlightTaxon = state.highlightTaxon === n.id ? null : n.id; renderTaxonomy(); renderSectionEntries(); } }, n.label);
    if (!n.children) return h('li', {}, label, h('div', { class: 'tdesc' }, n.description));
    return h('li', {}, h('details', { open: true }, h('summary', {}, label), h('ul', {}, n.children.map(node))));
  };
  $('taxonomyTree').replaceChildren(h('ul', { class: 'tree' }, state.content.heritageTaxonomy.children.map(node)));
}

function renderSectionTabs() {
  const { sections } = state.content;
  $('sectionTabs').replaceChildren(...Object.entries(sections).map(([id, s]) =>
    h('button', { class: state.section === id ? 'active' : '', onclick: () => openSection(id) }, s.title)));
  // historical_scenes_1 (collection) shown as landing cards before a section is chosen
  $('sectionLanding').replaceChildren(...Object.entries(sections).map(([id, s]) =>
    h('button', { class: 'scene-card', onclick: () => openSection(id) },
      h('img', { src: state.content.historicalScenes[id], alt: '' }),
      h('div', {}, h('strong', {}, s.title), h('p', {}, s.intro)))));
}

function renderSectionEntries() {
  if (!state.sectionContent) return;
  const t = state.highlightTaxon;
  const related = id => {
    if (!t) return false;
    const walk = n => n.id === t ? collect(n) : (n.children || []).flatMap(walk);
    const collect = n => [n.id, ...(n.children || []).flatMap(collect)];
    return walk(state.content.heritageTaxonomy).includes(id);
  };
  $('sectionEntries').replaceChildren(...state.sectionContent.entries.map(k =>
    h('article', { class: 'entry' + (k.taxonomy.some(related) ? ' highlight' : '') },
      h('h4', {}, k.title), h('p', {}, k.text),
      k.taxonomyLabels.length ? h('div', { class: 'tags' }, k.taxonomyLabels.map(l => h('span', { class: 'tag' }, l))) : null)));
}

// [human select] section → [tool_1 select] → [model_1 generate]~ narration
async function openSection(section) {
  state.section = section;
  renderSectionTabs();
  const { sectionContent, historicalScene } = await api('/api/section', { section });
  state.sectionContent = sectionContent;
  $('sectionLanding').classList.add('hidden');
  $('sectionView').classList.remove('hidden');
  $('sectionHero').style.backgroundImage = `url(${historicalScene})`;
  $('sectionTitle').textContent = sectionContent.title;
  $('sectionIntro').textContent = sectionContent.intro;
  renderSectionEntries();
  narrate(section);
}

async function narrate(section) {
  const box = $('narrationBox');
  box.replaceChildren(h('p', { class: 'loading' }, 'Fong Kam-tong is recalling…'));
  try {
    const { narration } = await api('/api/narrate', { section });
    if (state.section !== section) return;
    box.replaceChildren(h('p', {}, narration), h('button', { class: 'link', onclick: () => narrate(section) }, '↻ Tell it again'));
  } catch (e) {
    box.replaceChildren(h('p', { class: 'error' }, e.message), h('button', { class: 'link', onclick: () => narrate(section) }, 'Retry'));
  }
}

// =====================================================================
// Process 2 — Ask Historical Persona
// =====================================================================
$('askForm').addEventListener('submit', async e => {
  e.preventDefault();
  const question = $('questionInput').value.trim();
  if (!question) return;
  $('questionInput').value = '';
  const log = $('chatLog');
  log.append(h('div', { class: 'msg q' }, question));
  const pending = h('div', { class: 'msg a loading' }, '…');
  log.append(pending); log.scrollTop = log.scrollHeight;
  try {
    const { answer, sources } = await api('/api/ask', { question });
    const titles = sources.map(id => state.content.heritageKnowledge.find(k => k.id === id)?.title).filter(Boolean);
    pending.replaceWith(h('div', { class: 'msg a' }, answer, titles.length ? h('div', { class: 'sources' }, 'Based on: ' + titles.join(' · ')) : null));
  } catch (err) {
    pending.replaceWith(h('div', { class: 'msg a error' }, err.message));
  }
  log.scrollTop = log.scrollHeight;
});

// =====================================================================
// Process 3 — Create and Refine Heritage Scenes
// =====================================================================
function renderSettings() {
  const { themes, presets } = state.content;
  $('themeChoices').replaceChildren(...Object.entries(themes).map(([id, label]) =>
    h('button', { class: 'theme' + (state.sceneSettings.theme === id ? ' active' : ''), onclick: () => { state.sceneSettings.theme = id; renderSettings(); } }, label)));
  const names = { style: 'Style', timeOfDay: 'Time of day', weather: 'Weather' };
  $('presetChoices').replaceChildren(...Object.entries(presets).map(([key, values]) =>
    h('div', { class: 'preset' }, h('span', { class: 'lbl' }, names[key]),
      values.map(v => h('button', { class: 'chip' + (state.sceneSettings[key] === v ? ' active' : ''), onclick: () => { state.sceneSettings[key] = v; renderSettings(); } }, v)))));
  const rules = state.content.authenticityRules.filter(r => r.themes.includes(state.sceneSettings.theme));
  $('rulesList').replaceChildren(...rules.map(r => h('li', {}, h('b', {}, r.id), ' ', r.text)));
}

function setSteps(active, done = []) {
  const steps = [['match', 'Find heritage descriptions'], ['expand', 'Expand idea'], ['modify', 'Apply authenticity rules']];
  $('scaffoldSteps').replaceChildren(...steps.map(([id, label]) =>
    h('span', { class: 'step' + (done.includes(id) ? ' done' : '') + (active === id ? ' active' : '') }, label)));
}

function setBusy(b) {
  state.busy = b;
  for (const id of ['scaffoldBtn', 'acceptBtn', 'reviseBtn']) $(id).disabled = b;
  $('revalidateBtn').disabled = b || $('promptInput').value.trim() === state.prompt;
}

function addPromptVersion(text, source) {
  state.promptVersions.push({ text, source, at: new Date().toLocaleTimeString() });
  $('versionCount').textContent = state.promptVersions.length;
  $('promptVersions').replaceChildren(...state.promptVersions.map(v =>
    h('li', {}, h('small', {}, `${v.at} · ${v.source}`), h('div', {}, v.text))));
}

function showPrompt(prompt, adjustments) {
  state.prompt = prompt;
  $('promptInput').value = prompt;
  $('adjustments').replaceChildren(...(adjustments.length
    ? adjustments.map(a => h('li', {}, h('b', {}, a.rule), ' ', a.change))
    : [h('li', { class: 'muted' }, 'No changes were needed to satisfy the guardrails.')]));
  $('revalidateBtn').disabled = true;
}

// [human select] scene_settings, [human specify] idea → [model_1 match] → [model_1 expand]~ → [model_1 modify]~
$('scaffoldBtn').addEventListener('click', async () => {
  const idea = $('ideaInput').value.trim();
  if (!idea) { $('scaffoldStatus').textContent = 'Describe a scene first.'; return; }
  state.idea = idea;
  const sceneSettings = { ...state.sceneSettings };
  setBusy(true);
  $('scaffoldCard').classList.remove('hidden');
  $('promptInput').value = '';
  $('adjustments').replaceChildren();
  try {
    setSteps('match');
    $('scaffoldStatus').textContent = 'Looking up heritage descriptions…';
    const { categoryDescriptions } = await api('/api/scaffold/match', { idea, sceneSettings });
    state.categoryDescriptions = categoryDescriptions;
    $('categoryCount').textContent = categoryDescriptions.length;
    $('categoryList').replaceChildren(...categoryDescriptions.map(k => h('div', { class: 'cat' }, h('b', {}, k.title), ' — ', k.text)));

    setSteps('expand', ['match']);
    $('scaffoldStatus').textContent = 'Expanding your idea…';
    const { draftPrompt } = await api('/api/scaffold/expand', { idea, sceneSettings, categoryIds: categoryDescriptions.map(k => k.id) });
    state.draftPrompt = draftPrompt;
    $('draftPrompt').textContent = draftPrompt;

    setSteps('modify', ['match', 'expand']);
    $('scaffoldStatus').textContent = 'Checking historical authenticity…';
    const { prompt, adjustments } = await api('/api/scaffold/constrain', { prompt: draftPrompt, sceneSettings });
    showPrompt(prompt, adjustments);
    addPromptVersion(prompt, 'scaffolded');
    setSteps(null, ['match', 'expand', 'modify']);
    $('scaffoldStatus').textContent = '';
    $('promptStatus').textContent = 'Review the prompt, edit it if you like, then accept.';
    $('scaffoldCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    $('scaffoldStatus').textContent = 'Error: ' + e.message;
  } finally { setBusy(false); }
});

// =====================================================================
// Process 4 — Edit and Revalidate Prompt ([human modify] prompt_2 → [model_1 modify]~ prompt_1)
// =====================================================================
$('promptInput').addEventListener('input', () => {
  $('revalidateBtn').disabled = state.busy || $('promptInput').value.trim() === state.prompt;
  $('promptStatus').textContent = $('revalidateBtn').disabled ? '' : 'Edited — re-check it against the guardrails before accepting.';
});
$('revalidateBtn').addEventListener('click', async () => {
  const edited = $('promptInput').value.trim();
  if (!edited) return;
  addPromptVersion(edited, 'your edit');
  setBusy(true);
  $('promptStatus').textContent = 'Re-applying authenticity rules to your edit…';
  try {
    const { prompt, adjustments } = await api('/api/scaffold/constrain', { prompt: edited, sceneSettings: state.sceneSettings, visitorEdited: true });
    showPrompt(prompt, adjustments);
    addPromptVersion(prompt, 'revalidated');
    $('promptStatus').textContent = 'Revised prompt ready for review.';
  } catch (e) { $('promptStatus').textContent = 'Error: ' + e.message; }
  finally { setBusy(false); }
});

// [human select] confirmation → [tool_2 compose] → [model_2 modify]~ ×4
$('acceptBtn').addEventListener('click', async () => {
  if ($('promptInput').value.trim() !== state.prompt) {
    $('promptStatus').textContent = 'Your edit has not been checked yet — re-check it first.';
    return;
  }
  if (!state.prompt) return;
  setBusy(true);
  try {
    archiveRound();
    const synthesisRequest = await api('/api/synthesis/compose', { prompt: state.prompt, sceneSettings: state.sceneSettings, confirmation: 'accepted' });
    state.synthesisRequest = synthesisRequest;
    renderWorkflow(synthesisRequest);
    $('canvasCard').classList.remove('hidden');
    $('canvasCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    state.images = [null, null, null, null];
    state.selectedImage = null;
    renderImages();
    $('canvasStatus').textContent = 'Generating 4 images from the base rendering… (this can take a minute)';
    await Promise.all([0, 1, 2, 3].map(async v => {
      try { state.images[v] = await api('/api/synthesis/image', { synthesisRequest, variant: v }); }
      catch (e) { state.images[v] = { error: e.message }; }
      renderImages();
    }));
    const ok = state.images.filter(i => i && !i.error).length;
    $('canvasStatus').textContent = `${ok} of 4 images generated. Click one to select it.`;
  } catch (e) { $('canvasStatus').textContent = 'Error: ' + e.message; }
  finally { setBusy(false); }
});

function renderWorkflow(req) {
  $('workflowView').replaceChildren(...req.nodes.flatMap((n, i) => [
    i ? h('span', { class: 'edge' }, '→') : null,
    h('div', { class: 'node', title: JSON.stringify(n.inputs, null, 1) }, h('b', {}, n.type),
      h('small', {}, n.type === 'Img2ImgSampler' ? `denoise ${n.inputs.denoise} · batch ${n.inputs.batchSize}` : n.type === 'StylePreset' ? n.inputs.style : n.type === 'LoadImage' ? 'base rendering' : n.id === 'neg' ? 'negative' : n.id === 'pos' ? 'prompt' : '')),
  ]).filter(Boolean));
}

function renderImages() {
  $('imageGrid').replaceChildren(...state.images.map((img, i) => {
    if (!img) return h('div', { class: 'tile loading' }, h('div', { class: 'spinner' }), `Image ${i + 1}`);
    if (img.error) return h('div', { class: 'tile error' }, `Image ${i + 1} failed: ${img.error}`);
    img.url ||= svgUrl(img.svg);
    return h('figure', { class: 'tile' + (state.selectedImage === img ? ' selected' : ''), onclick: () => { state.selectedImage = img; renderImages(); } },
      h('img', { src: img.url, alt: img.title }), h('figcaption', {}, img.title));
  }));
  $('saveBtn').disabled = !state.selectedImage;
}

// [human modify] → back to idea (loop). Earlier rounds are kept for comparison.
function archiveRound() {
  const done = state.images.filter(i => i && !i.error);
  if (!done.length || state.rounds.some(r => r.images.includes(done[0]))) return;
  const req = state.synthesisRequest;
  state.rounds.unshift({ idea: state.idea, prompt: req.prompt, settings: { ...req.sceneSettings }, images: done });
  renderRounds();
}

$('reviseBtn').addEventListener('click', () => {
  archiveRound();
  $('ideaInput').focus();
  $('ideaInput').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('canvasStatus').textContent = 'Revise your idea (or theme/presets) and build a new prompt.';
});

function renderRounds() {
  $('roundsBox').classList.toggle('hidden', !state.rounds.length);
  $('roundsList').replaceChildren(...state.rounds.map((r, n) =>
    h('div', { class: 'round' },
      h('div', { class: 'round-meta' }, h('b', {}, `Round ${state.rounds.length - n}`), ` · ${r.settings.theme} · ${r.settings.style}`, h('div', { class: 'muted' }, r.idea)),
      h('div', { class: 'round-imgs' }, r.images.map(img => h('img', {
        src: img.url, alt: img.title, title: 'Select this image',
        class: state.selectedImage === img ? 'selected' : '',
        onclick: () => { state.selectedImage = img; renderImages(); renderRounds(); },
      }))))));
}

// =====================================================================
// Process 5 — Select and Save Image
// =====================================================================
$('saveBtn').addEventListener('click', async () => {
  const img = state.selectedImage; if (!img) return;
  const round = state.rounds.find(r => r.images.includes(img));
  try {
    await api('/api/saved', { svg: img.svg, title: img.title, prompt: round ? round.prompt : state.prompt, sceneSettings: round ? round.settings : state.sceneSettings });
    $('canvasStatus').textContent = `Saved “${img.title}”.`;
    refreshSavedCount();
  } catch (e) { $('canvasStatus').textContent = 'Error: ' + e.message; }
});

async function refreshSavedCount() {
  const items = await api('/api/saved');
  $('savedCount').textContent = items.length;
  return items;
}

async function loadSaved() {
  const items = await refreshSavedCount();
  $('savedGrid').replaceChildren(...(items.length ? items.map(it =>
    h('figure', { class: 'saved-item' }, h('img', { src: it.url, alt: it.title }),
      h('figcaption', {}, h('strong', {}, it.title), h('p', { class: 'muted' }, it.prompt),
        h('div', { class: 'row' }, h('a', { href: it.url, download: `${it.id}.svg` }, 'Download SVG'),
          h('a', { href: '#', onclick: e => { e.preventDefault(); downloadPng(it); } }, 'Download PNG')))))
    : [h('p', { class: 'muted' }, 'No saved images yet. Create some in the GenAI Module.')]));
}

function downloadPng(it) {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `${it.id}.png`; a.click();
  };
  img.src = it.url;
}

// ---------------- boot ----------------
(async function init() {
  state.content = await api('/api/content');
  $('baseRendering').src = state.content.diaolouRendering;
  renderTaxonomy();
  renderSectionTabs();
  renderSettings();
  setSteps(null);
  refreshSavedCount();
})();
