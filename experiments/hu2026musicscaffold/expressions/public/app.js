// Client orchestration of System X's three processes. State names follow the
// design's identifiers (without version suffix); versions are tracked in
// `history` so earlier sketches can be compared and restored.

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  intent: '',
  attributes: null,        // attributes_n (instruction record)
  attributesVersion: 0,
  guidance: null,          // guidance_n* (artifact language)
  matched_pattern: null,   // matched_pattern_n (formal)
  refinement_rules: null,  // refinement_rules_n (record)
  symbolic_sketch: null,   // symbolic_sketch_n (formal)
  sketch_audio: null,      // sketch_audio_n (audio, data URL)
  sketch_visual: null,     // sketch_visual_n (visual, SVG)
  music: null,             // music_1 (audio)
  alignment_report: null,  // alignment_report_1 (evaluation language)
  music_library: [],       // music_library_1* (records)
  afterLibrary: false,     // true once process 3 has composed a library entry
  history: [],             // all sketch versions (loop rounds)
  currentVersion: -1,
  busy: false,
};

// ---------------------------------------------------------------------------
// Progress bar showing the transformations of the running process.
const PROCESSES = {
  1: ['[model_1 expand]~', '[model_2 match]', '[model_1 generate]~ rules', '[tool_1 modify]', '[tool_2 translate]'],
  2: ['[human modify]', '[model_1 generate]~ guidance', '[model_2 match]', '[model_1 generate]~ rules', '[tool_1 modify]', '[tool_2 translate]'],
  3: ['[human specify]', '[model_3 generate]~', '[tool_3 evaluate]', '[tool_4 compose]'],
  '3b': ['[human modify]', '[model_1 generate]~ guidance', '[model_2 match]', '[model_1 generate]~ rules', '[tool_1 modify]', '[tool_2 translate]'],
};
let stepEls = [];
function startProcess(p) {
  const ol = $('#steps');
  const label = p === '3b' ? 'Process 3 (refine)' : `Process ${p}`;
  ol.innerHTML = `<li class="done">${label}</li>` + PROCESSES[p].map((s) => `<li>${esc(s)}</li>`).join('');
  stepEls = [...ol.children].slice(1);
}
function stepState(i, cls) { if (stepEls[i]) stepEls[i].className = cls; }

async function step(i, fn) {
  stepState(i, 'running');
  try { const r = await fn(); stepState(i, 'done'); return r; } catch (e) { stepState(i, 'error'); throw e; }
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), 8000);
}

function setBusy(b) {
  state.busy = b;
  $('#btn-sketch').disabled = b;
  $('#btn-resketch').disabled = b;
  $('#btn-confirm').disabled = b || !state.symbolic_sketch;
  document.body.style.cursor = b ? 'progress' : '';
}

async function guarded(fn) {
  if (state.busy) return;
  setBusy(true);
  try { await fn(); } catch (e) { toast(e.message); console.error(e); } finally { setBusy(false); }
}

// ---------------------------------------------------------------------------
// Shared tail of every process: match → rules → modify → translate.
async function sketchFrom(offset) {
  state.matched_pattern = await step(offset, () => api('/api/match', { attributes: state.attributes, guidance: state.guidance }));
  renderMatch();
  state.refinement_rules = await step(offset + 1, () => api('/api/rules', {
    attributes: state.attributes, guidance: state.guidance, matched_pattern: { id: state.matched_pattern.id },
  }));
  renderRules();
  const { symbolic_sketch } = await step(offset + 2, () => api('/api/apply', {
    matched_pattern: { id: state.matched_pattern.id }, refinement_rules: state.refinement_rules,
  }));
  state.symbolic_sketch = symbolic_sketch;
  const r = await step(offset + 3, () => api('/api/render', { symbolic_sketch }));
  state.sketch_audio = r.sketch_audio;
  state.sketch_visual = r.sketch_visual;
  pushHistory();
  renderSketch();
}

// Process 1: intent → attributes + guidance → … → sketch audio/visual
async function process1() {
  const intent = $('#intent').value.trim();
  if (!intent) return toast('Describe the music you want first.');
  startProcess(1);
  state.intent = intent;
  state.afterLibrary = false;
  const out = await step(0, () => api('/api/expand', { intent }));
  state.attributes = out.attributes;
  state.attributesVersion = 1;
  state.guidance = out.guidance;
  renderAttributes();
  renderGuidance();
  await sketchFrom(1);
}

// Process 2 (from a sketch) or the refine loop of process 3 (from the library):
// [human modify] attributes → [model_1 generate] guidance → … → sketch
async function processRefine() {
  const fromLibrary = state.afterLibrary;
  startProcess(fromLibrary ? '3b' : 2);
  const edited = await step(0, async () => readAttributesForm());
  const previous = state.guidance;
  state.attributes = edited;
  state.attributesVersion += 1;
  if (fromLibrary) state.guidance = null; // guidance is not part of the state after composing (process 3)
  renderAttributes();
  renderGuidance(true);
  const { guidance } = await step(1, () => api('/api/guidance', fromLibrary
    ? { attributes: edited, use_library: true }
    : { attributes: edited, previous_guidance: previous }));
  state.guidance = guidance;
  renderGuidance();
  await sketchFrom(2);
  // The loop closes in the sketch state; the user can refine again or confirm.
  state.afterLibrary = false;
}

// Process 3: [human specify] confirmation → [model_3 generate]~ music →
// [tool_3 evaluate] alignment report → [tool_4 compose] library entry
async function process3() {
  if (!state.symbolic_sketch) return;
  startProcess(3);
  const confirmation = await step(0, async () => (window.confirm(
    `Generate the full piece from sketch v${state.currentVersion + 1}? This takes a minute.`) ? 'confirm' : 'cancel'));
  if (confirmation !== 'confirm') { stepState(0, 'error'); return; }
  $('#music').innerHTML = '<span class="muted">Composing the full piece… (model_3)</span>';
  $('#report').innerHTML = '<span class="muted">Waiting for music…</span>';
  const { music, music_visual } = await step(1, () => api('/api/compose', {
    attributes: state.attributes, symbolic_sketch: state.symbolic_sketch, confirmation,
  }));
  state.music = { ...music, visual: music_visual };
  renderMusic();
  state.alignment_report = await step(2, () => api('/api/evaluate', { attributes: state.attributes, music }));
  renderReport();
  const { library } = await step(3, () => api('/api/library', {
    attributes: state.attributes, intent: state.intent, symbolic_sketch: state.symbolic_sketch,
    music, alignment_report: state.alignment_report, matched_pattern_id: state.matched_pattern?.id,
  }));
  state.music_library = library;
  state.afterLibrary = true;
  renderLibrary();
  $('#btn-resketch').textContent = 'Adjust attributes & re-sketch';
}

// ---------------------------------------------------------------------------
// Attributes form ([human modify] on attributes)
const FIELDS = ['genre', 'mood', 'tempo_bpm', 'key', 'mode', 'energy', 'time_signature', 'bars', 'instruments'];

function readAttributesForm() {
  const f = $('#attributes');
  const fd = new FormData(f);
  const a = {
    genre: fd.get('genre'), mood: fd.get('mood'), tempo_bpm: Number(fd.get('tempo_bpm')), key: fd.get('key'),
    mode: fd.get('mode'), energy: fd.get('energy'), time_signature: fd.get('time_signature'), bars: Number(fd.get('bars')),
    instruments: String(fd.get('instruments')).split(',').map((s) => s.trim()).filter(Boolean),
  };
  if (!f.reportValidity()) throw new Error('Please fix the attribute fields.');
  return a;
}

function renderAttributes() {
  const f = $('#attributes');
  f.classList.toggle('disabled', !state.attributes);
  $('#attr-version').textContent = state.attributes ? `attributes_${state.attributesVersion}` : '';
  if (!state.attributes) return;
  for (const k of FIELDS) {
    const v = k === 'instruments' ? state.attributes[k].join(', ') : state.attributes[k];
    const el = f.elements[k];
    if (el instanceof RadioNodeList) [...el].forEach((r) => { r.checked = r.value === v; });
    else el.value = v;
  }
  markChanged();
}

function markChanged() {
  if (!state.attributes) return;
  const f = $('#attributes');
  for (const k of FIELDS) {
    const cur = k === 'instruments' ? state.attributes[k].join(', ') : String(state.attributes[k]);
    const el = f.elements[k];
    const val = el instanceof RadioNodeList ? el.value : el.value;
    const target = el instanceof RadioNodeList ? el[0].closest('fieldset') : el;
    target.classList.toggle('changed', String(val) !== cur);
  }
}

function renderGuidance(loading) {
  const ul = $('#guidance');
  if (loading) { ul.innerHTML = '<li class="muted">Regenerating guidance…</li>'; return; }
  ul.innerHTML = state.guidance?.length ? state.guidance.map((g) => `<li>${esc(g)}</li>`).join('') : '<li class="muted">—</li>';
}

function renderMatch() {
  const m = state.matched_pattern;
  $('#match').className = 'card';
  $('#match').innerHTML = m ? `<b>Matched pattern:</b> <code>${esc(m.id)}</code><br><span class="muted">${esc(m.reason)}</span>` : 'No sketch yet.';
}

function renderRules() {
  const r = state.refinement_rules;
  const el = $('#rules');
  if (!r) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const rows = [
    ['tempo', `${r.tempo_bpm} BPM`], ['transpose', `${r.transpose_semitones > 0 ? '+' : ''}${r.transpose_semitones} semitones`],
    ['mode', r.mode], ['instruments', Object.entries(r.instruments).map(([k, v]) => `${k}→${v}`).join(', ') || '—'],
    ['velocity', `×${r.velocity_scale}`], ['density', r.density], ['repeat', `×${r.repeat}`],
    ['drop tracks', r.drop_tracks.join(', ') || '—'], ['rationale', r.rationale],
  ];
  el.innerHTML = `<b>Refinement rules</b><table class="rules">${rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;
}

function highlightMsk(src) {
  return esc(src).split('\n').map((line) => {
    if (line.startsWith('@')) return `<span class="meta">${line}</span>`;
    return line
      .replace(/^(track\s+\S+)/, '<span class="kw">$1</span>')
      .replace(/(\[[^\]]+\]:[\d.]+)/g, '<span class="chord">$1</span>')
      .replace(/(?<=\s)([ksh]:[\d.]+)/g, '<span class="drum">$1</span>')
      .replace(/(?<=\s)(r:[\d.]+)/g, '<span class="rest">$1</span>')
      .replace(/\s\|/g, ' <span class="bar">|</span>');
  }).join('\n');
}

function renderSketch() {
  const has = !!state.symbolic_sketch;
  $('#sketch-visual').innerHTML = has ? state.sketch_visual : '';
  const audio = $('#sketch-audio');
  audio.classList.toggle('hidden', !has);
  if (has && audio.src !== state.sketch_audio) audio.src = state.sketch_audio;
  $('#sketch-code-wrap').classList.toggle('hidden', !has);
  $('#sketch-code').innerHTML = has ? highlightMsk(state.symbolic_sketch) : '';
  $('#sketch-version').textContent = has ? `symbolic_sketch v${state.currentVersion + 1}` : '';
  $('#btn-confirm').disabled = state.busy || !has;
  renderHistory();
}

function pushHistory() {
  state.history.push({
    attributes: state.attributes, attributesVersion: state.attributesVersion, guidance: state.guidance,
    matched_pattern: state.matched_pattern, refinement_rules: state.refinement_rules,
    symbolic_sketch: state.symbolic_sketch, sketch_audio: state.sketch_audio, sketch_visual: state.sketch_visual,
    time: new Date(),
  });
  state.currentVersion = state.history.length - 1;
}

function renderHistory() {
  const ol = $('#history');
  if (!state.history.length) return;
  ol.innerHTML = state.history.map((h, i) => `<li data-i="${i}" class="${i === state.currentVersion ? 'current' : ''}">
    v${i + 1} · <code>${esc(h.matched_pattern.id)}</code> · ${esc(h.attributes.genre)}, ${esc(h.attributes.mood)},
    ${h.attributes.tempo_bpm} BPM, ${esc(h.attributes.key)} ${esc(h.attributes.mode)}
    <span class="muted">${h.time.toLocaleTimeString()}</span></li>`).join('');
}

$('#history').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li || state.busy) return;
  const h = state.history[Number(li.dataset.i)];
  Object.assign(state, {
    attributes: h.attributes, attributesVersion: h.attributesVersion, guidance: h.guidance,
    matched_pattern: h.matched_pattern, refinement_rules: h.refinement_rules, symbolic_sketch: h.symbolic_sketch,
    sketch_audio: h.sketch_audio, sketch_visual: h.sketch_visual, currentVersion: Number(li.dataset.i), afterLibrary: false,
  });
  renderAttributes(); renderGuidance(); renderMatch(); renderRules(); renderSketch();
});

function renderMusic() {
  const m = state.music;
  $('#music').className = 'card';
  $('#music').innerHTML = `<b>${esc(m.title || 'Untitled')}</b>
    <audio controls src="${esc(m.audio_url)}"></audio>
    <div class="roll">${m.visual}</div>
    <details><summary>Score (MSK)</summary><pre class="code">${highlightMsk(m.msk)}</pre></details>`;
}

function renderReport() {
  const r = state.alignment_report;
  $('#report').className = 'card';
  const [verdict] = r.text.split('\n');
  $('#report').innerHTML = `<div><span class="score">${r.score}/${r.total}</span> ${esc(verdict)}</div>
    ${r.checks.map((c) => `<div class="check ${c.ok ? 'ok' : 'bad'}"><b>${esc(c.aspect)}</b>: expected ${esc(c.expected)}; found ${esc(c.observed)}${c.note ? ` <span class="muted">— ${esc(c.note)}</span>` : ''}</div>`).join('')}`;
}

function renderLibrary() {
  const ul = $('#library');
  ul.innerHTML = state.music_library.length ? state.music_library.map((e) => `<li>
    <b>${esc(e.title)}</b> <span class="meta">${new Date(e.created).toLocaleString()}</span>
    <div class="meta">${esc(e.attributes.genre)} · ${esc(e.attributes.mood)} · ${e.attributes.tempo_bpm} BPM · ${esc(e.attributes.key)} ${esc(e.attributes.mode)} · ${e.attributes.bars} bars · aligned ${e.alignment.score}/${e.alignment.total}</div>
    <audio controls preload="none" src="${esc(e.audio_url)}"></audio></li>`).join('')
    : '<li class="muted">Generated pieces are collected here.</li>';
}

// ---------------------------------------------------------------------------
$('#btn-sketch').addEventListener('click', () => guarded(process1));
$('#attributes').addEventListener('submit', (e) => { e.preventDefault(); guarded(processRefine); });
$('#attributes').addEventListener('input', markChanged);
$('#btn-confirm').addEventListener('click', () => guarded(process3));

(async () => {
  try { state.music_library = await api('/api/library'); } catch { /* ignore */ }
  renderLibrary();
})();
