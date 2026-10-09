// System X — client. Orchestrates the design's three processes; each server call is one transformation.
//
// Process 1  intent → [model_1 expand]~ → [model_2 match] → [model_1 generate]~ rules → [tool_1 modify] → [tool_2 translate]
// Process 2  sketch → [human modify] attributes → [model_1 generate]~ guidance → match → rules → refine → preview → (loop)
// Process 3  sketch → [human specify] confirmation → [model_3 generate]~ → [tool_3 evaluate] → [tool_4 compose]
//            → [human modify] → guidance → match → rules → refine → preview → back to the sketch

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));

const STARTERS = [
  { label: '🏁 Winning a race', text: 'An exciting, fast song for the moment I cross the finish line and win the race.' },
  { label: '🌧️ Rainy afternoon', text: 'A calm, cosy tune for reading by the window on a rainy afternoon.' },
  { label: '🎮 Video game level', text: 'Bouncy retro music for the first level of my own video game.' },
  { label: '🌌 Space journey', text: 'A big, dramatic piece about floating through space and seeing Earth from far away.' },
  { label: '💔 Missing a friend', text: 'A slow, a bit sad song about missing a friend who moved to another city.' },
  { label: '🛹 Skate park', text: 'A laid-back groove with a cool beat for skating with friends after school.' },
];

const ATTR_LABELS = { title: 'Title', genre: 'Genre', mood: 'Mood', tempo: 'Tempo', key: 'Key', mode: 'Mode', timeSignature: 'Time signature', rhythm: 'Rhythm', instruments: 'Instruments', energy: 'Energy', bars: 'Length' };

/** Application state, named after the design's representations. */
const state = {
  step: 'describe',
  schema: null,
  musicPatterns: [], // music_patterns_1
  intent: '', // intent_1
  rounds: [], // each round: { attributes, guidance, matchedPattern, ranking, refinementRules, symbolicSketch, sketchAudio, sketchVisual, midiUrl, origin }
  current: -1,
  draft: null, // attributes being edited ([human modify]) before they become attributes_n+1
  revising: false, // process 3 loop: modifying after a full song (no previous guidance in context)
  confirmation: null, // confirmation_1
  music: null, // music_1
  alignmentReport: null, // alignment_report_1
  libraryEntry: null,
  musicLibrary: [], // music_library_1
  busy: null, // { title, steps: [{ label, status }] }
  error: null,
};
const round = () => state.rounds[state.current];

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 3500);
}

// ---------- pipeline with visible progress ----------

function startBusy(title, labels) {
  state.busy = { title, steps: labels.map((label) => ({ label, status: 'waiting' })) };
  state.error = null;
  render();
}
async function stepRun(i, fn) {
  state.busy.steps[i].status = 'running'; renderBusy();
  try {
    const out = await fn();
    state.busy.steps[i].status = 'done'; renderBusy();
    return out;
  } catch (e) {
    state.busy.steps[i].status = 'failed';
    throw e;
  }
}

const SKETCH_STEPS = ['Finding a matching music pattern (model_2 match)', 'Planning music-theory adjustments (model_1 generate)', 'Building your sketch (tool_1 modify)', 'Rendering playback and piano roll (tool_2 translate)'];

/** match → rules → refine → preview: shared tail of all three processes. */
async function buildSketch(attributes, guidance, offset) {
  const { matched, ranking } = await stepRun(offset, () => api('/api/match', { attributes }));
  const { refinementRules } = await stepRun(offset + 1, () => api('/api/rules', { attributes, guidance, matchedPatternId: matched.id }));
  const { symbolicSketch } = await stepRun(offset + 2, () => api('/api/refine', { attributes, matchedPatternId: matched.id, refinementRules }));
  const preview = await stepRun(offset + 3, () => api('/api/preview', { symbolicSketch }));
  return { matchedPattern: matched, ranking, refinementRules, symbolicSketch, ...preview };
}

// Process 1
async function interpretIntent() {
  const intent = $('#intent').value.trim();
  if (intent.length < 3) return toast('Describe your music idea first ✍️');
  state.intent = intent;
  startBusy('Turning your idea into music…', ['Interpreting your idea (model_1 expand)', ...SKETCH_STEPS]);
  try {
    const { attributes, guidance } = await stepRun(0, () => api('/api/expand', { intent }));
    const built = await buildSketch(attributes, guidance, 1);
    state.rounds = [{ attributes, guidance, ...built, origin: 'From your description' }];
    state.current = 0;
    state.draft = structuredClone(attributes);
    state.revising = false;
    state.music = null; state.alignmentReport = null; state.libraryEntry = null;
    state.step = 'sketch';
  } catch (e) { state.error = e.message; }
  state.busy = null;
  render();
}

// Process 2 (refine) and the process-3 loop (revise after a full song)
async function rebuildFromDraft() {
  const attributes = structuredClone(state.draft);
  const previousGuidance = state.revising ? null : round().guidance;
  startBusy(state.revising ? 'Rebuilding your plan…' : 'Updating your sketch…', ['Writing new guidance and questions (model_1 generate)', ...SKETCH_STEPS]);
  try {
    const { guidance } = await stepRun(0, () => api('/api/guidance', { attributes, previousGuidance }));
    const built = await buildSketch(attributes, guidance, 1);
    state.rounds.push({ attributes, guidance, ...built, origin: state.revising ? 'Revised after full song' : 'Your changes' });
    state.current = state.rounds.length - 1;
    state.draft = structuredClone(attributes);
    state.revising = false;
    state.step = 'sketch';
  } catch (e) { state.error = e.message; }
  state.busy = null;
  render();
}

// Process 3
async function makeFullSong() {
  const dlg = $('#confirm-dialog');
  const a = round().attributes;
  $('#confirm-summary').innerHTML = [a.genre, a.mood, `${a.tempo} BPM`, `${a.key} ${a.mode}`, a.rhythm, ...a.instruments].map((x) => `<span class="chip">${esc(x)}</span>`).join('');
  dlg.returnValue = '';
  dlg.showModal();
  await new Promise((r) => dlg.addEventListener('close', r, { once: true }));
  if (dlg.returnValue !== 'confirm') return;
  state.confirmation = 'confirm'; // confirmation_1 ([human specify])
  state.step = 'song';
  const r = round();
  startBusy('Making your full song…', ['Composing the full song (model_3 generate — this can take a minute)', 'Checking it against your plan (tool_3 evaluate)', 'Saving to your library (tool_4 compose)']);
  try {
    const { music } = await stepRun(0, () => api('/api/music', { attributes: r.attributes, symbolicSketch: r.symbolicSketch, confirmation: state.confirmation }));
    state.music = music;
    const { alignmentReport } = await stepRun(1, () => api('/api/align', { attributes: r.attributes, musicId: music.id }));
    state.alignmentReport = alignmentReport;
    const { entry } = await stepRun(2, () => api('/api/library', { attributes: r.attributes, symbolicSketch: r.symbolicSketch, sketchAudioUrl: r.sketchAudio.url, musicId: music.id, alignmentReport }));
    state.libraryEntry = entry;
    await loadLibrary();
  } catch (e) { state.error = e.message; }
  state.busy = null;
  render();
}

async function acceptSong() {
  const { entry } = await api('/api/library/accept', { id: state.libraryEntry.id });
  state.libraryEntry = entry;
  await loadLibrary();
  toast('🎉 Song accepted and kept in your library!');
  render();
}

function startRevise() {
  state.revising = true;
  state.draft = structuredClone(round().attributes);
  state.step = 'sketch';
  render();
}

async function loadLibrary() {
  const { musicLibrary } = await api('/api/library');
  state.musicLibrary = musicLibrary;
  $('#library-count').textContent = musicLibrary.length ? `(${musicLibrary.length})` : '';
  renderLibrary();
}

// ---------- rendering ----------

function render() {
  for (const b of document.querySelectorAll('#stepper button')) {
    const s = b.dataset.step;
    b.classList.toggle('active', s === state.step);
    b.disabled = (s === 'sketch' && !state.rounds.length) || (s === 'song' && !state.music && state.step !== 'song');
  }
  const app = $('#app');
  if (state.busy) { app.innerHTML = `<section class="card busy" id="busy"></section>`; renderBusy(); return; }
  const err = state.error ? `<div class="error">⚠️ ${esc(state.error)} <button class="ghost" data-act="dismiss">Dismiss</button></div>` : '';
  app.innerHTML = err + (state.step === 'describe' ? viewDescribe() : state.step === 'sketch' ? viewSketch() : viewSong());
  bind();
}

function renderBusy() {
  const el = $('#busy');
  if (!el || !state.busy) return;
  el.innerHTML = `<h2>${esc(state.busy.title)}</h2><ol class="progress">${state.busy.steps.map((s) => `<li class="${s.status}"><span class="dot"></span>${esc(s.label)}</li>`).join('')}</ol>`;
}

function viewDescribe() {
  return `<section class="describe card">
    <h1>What music do you want to make?</h1>
    <p class="muted">Describe a feeling, a moment, a place or a story. Don't worry about music words — we'll figure those out together.</p>
    <textarea id="intent" rows="4" maxlength="1200" placeholder="e.g. A song for the moment I score the winning goal…">${esc(state.intent)}</textarea>
    <div class="starters"><span class="muted">Or start from:</span>${STARTERS.map((s, i) => `<button class="chip-btn" data-starter="${i}">${s.label}</button>`).join('')}</div>
    <div class="row end"><button class="primary big" data-act="interpret">✨ Turn my idea into music</button></div>
  </section>`;
}

const guidanceFor = (g, attr) => g.filter((x) => x.attribute === attr || (attr === 'key' && x.attribute === 'mode'));

function attributeField(name, value, schema, guidance) {
  const opts = (list, cur, kind = name) => list.map((o) => `<button type="button" class="opt ${String(o) === String(cur) ? 'on' : ''}" data-set="${kind}" data-val="${esc(o)}">${esc(o)}</button>`).join('');
  let input;
  switch (name) {
    case 'title': input = `<input data-field="title" value="${esc(value)}" maxlength="60" />`; break;
    case 'mood': input = `<input data-field="mood" value="${esc(value)}" maxlength="40" />`; break;
    case 'genre': input = `<select data-field="genre">${schema.genres.map((g) => `<option ${g === value ? 'selected' : ''}>${g}</option>`).join('')}</select>`; break;
    case 'key': input = `<select data-field="key">${schema.keys.map((k) => `<option ${k === value ? 'selected' : ''}>${k}</option>`).join('')}</select> ${opts(schema.modes, state.draft.mode, 'mode')}`; break;
    case 'tempo': input = `<input type="range" min="60" max="180" data-field="tempo" value="${value}" /> <output>${value} BPM</output>`; break;
    case 'timeSignature': input = opts(schema.timeSignatures, value); break;
    case 'rhythm': input = opts(schema.rhythms, value); break;
    case 'energy': input = opts([1, 2, 3, 4, 5], value); break;
    case 'bars': input = opts(schema.bars, value) + '<span class="muted"> bars</span>'; break;
    case 'instruments': input = schema.instruments.map((i) => `<button type="button" class="opt ${value.includes(i) ? 'on' : ''}" data-toggle="instruments" data-val="${i}">${i}</button>`).join(''); break;
  }
  const g = guidance ? guidanceFor(guidance, name) : [];
  return `<div class="field"><label>${ATTR_LABELS[name]}${name === 'key' ? ' & mode' : ''}</label><div class="control">${input}</div>
    ${g.map((x) => `<div class="guidance"><p>💡 ${esc(x.explanation)}</p>${x.question ? `<p class="question">🤔 ${esc(x.question)}</p>` : ''}</div>`).join('')}</div>`;
}

function viewSketch() {
  const r = round();
  const d = state.draft;
  const changed = JSON.stringify(d) !== JSON.stringify(r.attributes);
  const guidance = state.revising ? null : r.guidance;
  const overall = guidance ? guidance.filter((g) => g.attribute === 'overall') : [];
  const fields = ['title', 'genre', 'mood', 'tempo', 'key', 'timeSignature', 'rhythm', 'instruments', 'energy', 'bars'];
  return `<div class="sketch-layout">
    <section class="card attrs">
      <h2>${state.revising ? 'Revise your plan' : 'Your musical plan'}</h2>
      ${state.revising ? '<p class="note">Your song is saved in the library. Change anything below, rebuild the sketch, and make the song again.</p>' : ''}
      ${overall.map((g) => `<div class="guidance overall"><p>💬 ${esc(g.explanation)}</p>${g.question ? `<p class="question">🤔 ${esc(g.question)}</p>` : ''}</div>`).join('')}
      <form id="attr-form">${fields.map((f) => attributeField(f, d[f], state.schema, guidance)).join('')}</form>
      <div class="row sticky">
        <button class="ghost" data-act="reset" ${changed ? '' : 'disabled'}>Undo changes</button>
        <button class="primary" data-act="rebuild" ${changed || state.revising ? '' : 'disabled'}>🔁 Rebuild sketch</button>
      </div>
    </section>
    <section class="sketch-col">
      <div class="card">
        <div class="row between"><h2>🎧 Sketch: ${esc(r.attributes.title)}</h2><span class="muted">round ${state.current + 1} · ${esc(r.origin)}</span></div>
        ${player(r.sketchAudio.url, r.sketchVisual.svg, 'sketch')}
        <div class="row between">
          <span class="muted">${r.symbolicSketch.bars} bars · ${r.sketchAudio.seconds}s · ${r.symbolicSketch.tracks.map((t) => `${esc(t.name)}: ${esc(t.instrument)}`).join(' · ')}</span>
          <a class="ghost small" href="${r.midiUrl}" download="${esc(r.attributes.title)}.mid">⬇ MIDI</a>
        </div>
        <div class="row end"><button class="primary big" data-act="song" ${changed ? 'disabled title="Rebuild the sketch first"' : ''}>🎼 I'm happy — make the full song</button></div>
      </div>
      <div class="card">
        <h3>How the sketch was made</h3>
        <p><b>Matched pattern:</b> ${esc(r.matchedPattern.name)} <span class="muted">— ${esc(r.matchedPattern.description)}</span></p>
        <div class="ranking">${r.ranking.map((x) => `<div class="bar-row"><span>${esc(x.name)}</span><span class="bar"><i style="width:${Math.max(4, x.score * 100)}%"></i></span><span class="num">${Math.round(x.score * 100)}%</span></div>`).join('')}</div>
        <h4>Music-theory adjustments</h4>
        <ul class="rationale">${r.refinementRules.rationale.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <p class="chips">${['voicing', 'melodyDensity', 'drumIntensity'].map((k) => `<span class="chip">${k}: ${esc(r.refinementRules[k])}</span>`).join('')}<span class="chip">swing: ${r.refinementRules.swing}</span></p>
        <details><summary>Pattern code</summary><pre class="code">${highlight(JSON.stringify(r.matchedPattern, null, 1))}</pre></details>
      </div>
      ${state.rounds.length > 1 ? `<div class="card"><h3>Earlier versions</h3><p class="muted">Listen back and compare. "Go back" restores that version's plan.</p>
        <div class="versions">${state.rounds.map((v, i) => `<div class="version ${i === state.current ? 'on' : ''}">
          <b>Round ${i + 1}</b> <span class="muted">${esc(v.origin)}</span>
          <span class="chips">${diffChips(state.rounds[i - 1]?.attributes, v.attributes)}</span>
          <audio controls preload="none" src="${v.sketchAudio.url}"></audio>
          ${i === state.current ? '<span class="muted">current</span>' : `<button class="ghost small" data-restore="${i}">Go back</button>`}
        </div>`).join('')}</div></div>` : ''}
    </section>
  </div>`;
}

function diffChips(prev, cur) {
  if (!prev) return '';
  return Object.keys(cur).filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(cur[k]))
    .map((k) => `<span class="chip">${ATTR_LABELS[k]}: ${esc(Array.isArray(cur[k]) ? cur[k].join(', ') : cur[k])}</span>`).join('');
}

function viewSong() {
  const m = state.music;
  const rep = state.alignmentReport;
  if (!m) return `<section class="card"><p>No song yet. Go back to your sketch and make the full song.</p></section>`;
  const badge = { match: '✅ matches', close: '🟡 close', off: '🔴 different', listen: '👂 you decide' };
  return `<div class="song-layout">
    <section class="card">
      <div class="row between"><h2>🎵 ${esc(round().attributes.title)}</h2><span class="muted">${m.seconds}s · ${m.sections.map((s) => esc(s.name)).join(' → ')}</span></div>
      ${player(m.audioUrl, m.visual, 'song')}
      <div class="row between"><span class="muted small">${esc(m.producedBy)}</span><a class="ghost small" href="${m.midiUrl}" download>⬇ MIDI</a></div>
    </section>
    ${rep ? `<section class="card">
      <div class="row between"><h2>Does it match your plan?</h2><span class="score">${rep.score}%</span></div>
      <p>${esc(rep.summary)}</p>
      <table class="report"><thead><tr><th>Attribute</th><th>You wanted</th><th>Measured</th><th></th><th>What it means</th></tr></thead>
      <tbody>${rep.rows.map((r) => `<tr class="${r.status}"><td>${esc(r.attribute)}</td><td>${esc(r.wanted)}</td><td>${esc(r.measured)}</td><td class="badge">${badge[r.status]}</td><td>${esc(r.note)}</td></tr>`).join('')}</tbody></table>
    </section>` : ''}
    <section class="card row between">
      <span>${state.libraryEntry ? (state.libraryEntry.status === 'accepted' ? '🏆 Accepted — saved in your library.' : '📚 Saved to your library with its plan.') : ''}</span>
      <span class="row">
        <button class="ghost" data-act="revise">✏️ Revise the plan</button>
        ${state.libraryEntry && state.libraryEntry.status !== 'accepted' ? '<button class="primary" data-act="accept">👍 I love it — accept</button>' : ''}
        ${state.libraryEntry?.status === 'accepted' ? '<button class="ghost" data-act="new">✨ Start a new song</button>' : ''}
      </span>
    </section>
  </div>`;
}

function player(url, svg, id) {
  return `<div class="player" data-player="${id}"><div class="roll">${svg}</div><audio controls src="${url}"></audio></div>`;
}

function highlight(json) {
  return esc(json).replace(/(&quot;[^&]*?&quot;)(\s*:)?/g, (m, s, colon) => (colon ? `<span class="k">${s}</span>${colon}` : `<span class="s">${s}</span>`))
    .replace(/\b(-?\d+(?:\.\d+)?)\b/g, '<span class="n">$1</span>');
}

function renderLibrary() {
  const list = $('#library-list');
  if (!state.musicLibrary.length) { list.innerHTML = '<p class="muted">No songs yet. Make your first full song!</p>'; return; }
  list.innerHTML = state.musicLibrary.map((e) => `<article class="lib-item">
    <div class="row between"><b>${esc(e.title)}</b><span class="tag ${e.status}">${e.status}</span></div>
    <span class="muted small">${new Date(e.createdAt).toLocaleString()} · ${e.music.seconds}s · match ${e.alignmentReport.score}%</span>
    <audio controls preload="none" src="${e.music.audioUrl}"></audio>
    <details><summary>Plan</summary><p class="chips">${Object.entries(e.attributes).map(([k, v]) => `<span class="chip">${ATTR_LABELS[k]}: ${esc(Array.isArray(v) ? v.join(', ') : v)}</span>`).join('')}</p>
      ${e.plan.sketchAudioUrl ? `<p class="muted small">Sketch:</p><audio controls preload="none" src="${e.plan.sketchAudioUrl}"></audio>` : ''}
      <p class="small">${esc(e.alignmentReport.summary)}</p></details>
  </article>`).join('');
}

// ---------- events ----------

function bind() {
  document.querySelectorAll('[data-starter]').forEach((b) => b.addEventListener('click', () => { $('#intent').value = STARTERS[b.dataset.starter].text; $('#intent').focus(); }));
  document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (ev) => {
    ev.preventDefault();
    const act = b.dataset.act;
    if (act === 'interpret') interpretIntent();
    if (act === 'rebuild') rebuildFromDraft();
    if (act === 'reset') { state.draft = structuredClone(round().attributes); render(); }
    if (act === 'song') makeFullSong();
    if (act === 'revise') startRevise();
    if (act === 'accept') acceptSong();
    if (act === 'dismiss') { state.error = null; render(); }
    if (act === 'new') { state.step = 'describe'; state.intent = ''; render(); }
  }));
  document.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', () => {
    state.current = Number(b.dataset.restore);
    state.draft = structuredClone(round().attributes);
    render();
  }));
  // [human modify] on attributes
  const form = $('#attr-form');
  if (form) {
    form.addEventListener('input', (e) => {
      const t = e.target;
      const f = t.dataset.field;
      if (!f) return;
      state.draft[f] = f === 'tempo' ? Number(t.value) : t.value;
      if (f === 'tempo') { t.nextElementSibling.textContent = `${t.value} BPM`; }
      updateDirty();
    });
    form.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') render(); });
    form.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.set; const v = b.dataset.val;
      state.draft[k] = ['energy', 'bars'].includes(k) ? Number(v) : v;
      render();
    }));
    form.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
      const list = state.draft.instruments;
      const v = b.dataset.val;
      if (list.includes(v)) { if (list.length > 1) list.splice(list.indexOf(v), 1); else toast('Keep at least one instrument'); } else if (list.length < 5) list.push(v); else toast('Up to 5 instruments');
      render();
    }));
  }
  // Piano-roll playhead synced to audio
  document.querySelectorAll('[data-player]').forEach((p) => {
    const audio = $('audio', p);
    const line = $('.playhead', p);
    if (!audio || !line) return;
    const L = Number(line.dataset.left), R = Number(line.dataset.right);
    const tick = () => {
      const dur = audio.duration || 1;
      const x = L + Math.min(1, audio.currentTime / dur) * (R - L);
      line.setAttribute('x1', x); line.setAttribute('x2', x);
      if (!audio.paused) requestAnimationFrame(tick);
    };
    audio.addEventListener('play', tick);
    audio.addEventListener('seeked', tick);
    $('svg', p).addEventListener('click', (ev) => {
      const svg = ev.currentTarget; const box = svg.getBoundingClientRect();
      const vx = ((ev.clientX - box.left) / box.width) * Number(line.dataset.width);
      if (audio.duration) { audio.currentTime = Math.max(0, Math.min(1, (vx - L) / (R - L))) * audio.duration; tick(); }
    });
  });
}

function updateDirty() {
  const changed = JSON.stringify(state.draft) !== JSON.stringify(round().attributes);
  const rb = $('[data-act="rebuild"]'); if (rb) rb.disabled = !(changed || state.revising);
  const rs = $('[data-act="reset"]'); if (rs) rs.disabled = !changed;
  const sg = $('[data-act="song"]'); if (sg) sg.disabled = changed;
}

$('#stepper').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled || state.busy) return;
  state.step = b.dataset.step;
  render();
});
$('#open-library').addEventListener('click', () => { $('#library').hidden = false; });
$('#close-library').addEventListener('click', () => { $('#library').hidden = true; });

(async function init() {
  [state.schema, state.musicPatterns] = await Promise.all([api('/api/schema'), api('/api/patterns')]);
  await loadLibrary();
  render();
})();
