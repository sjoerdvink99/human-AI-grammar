// Client state = the design's representations, keyed by identifier (without version).
// Each human operation is a UI affordance; each tool/model operation is one POST /api/<step>.
const $ = (s) => document.querySelector(s);
const STORE = 'systemx-project';
const ARTIFACTS = ['r1', 'r5', 'r7', 'r9', 'r12', 'r15', 'r16']; // keep earlier versions for Undo

const empty = () => ({
  r1: '', r2: null, r3: [], r4: '', r5: '', r6: '', r7: [], r8: '', r9: [], r10: [], r11: [], r12: [], r13: [],
  r14: [], r15: [], r16: '', r17: [], r19: null, r21: -1, r22: -1, r23: -1, history: {},
});
let p = Object.assign(empty(), JSON.parse(localStorage.getItem(STORE) || '{}'));
let presets = [];
let busy = false;

const save = () => localStorage.setItem(STORE, JSON.stringify(p));
const clone = (v) => JSON.parse(JSON.stringify(v));
function pushHistory(key, prev = p[key]) {
  (p.history[key] ||= []).push(clone(prev));
  if (p.history[key].length > 20) p.history[key].shift();
}
function setArtifact(key, value) {
  if (ARTIFACTS.includes(key) && JSON.stringify(p[key]) !== JSON.stringify(value) && (Array.isArray(p[key]) ? p[key].length : p[key])) pushHistory(key);
  p[key] = value;
}

function status(msg, err = false) { const el = $('#status'); el.textContent = msg; el.className = 'status' + (err ? ' err' : ''); }

async function api(step, body, stageEl) {
  stageEl?.classList.add('busy');
  try {
    const res = await fetch(`/api/${step}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    for (const [k, v] of Object.entries(data)) setArtifact(k, v);
    save();
    return data;
  } finally { stageEl?.classList.remove('busy'); }
}

async function guarded(label, fn) {
  if (busy) return;
  busy = true; render(); status(label + '…');
  try { await fn(); status('Done.'); }
  catch (e) { status(e.message, true); console.error(e); }
  finally { busy = false; render(); }
}

// ---------------- process 1: full pipeline ----------------
const S = (id) => document.getElementById(id);
const PIPELINE = [
  { step: 'compose-title-prompt', label: 'Compose title prompt (r4)', body: () => ({ r1: p.r1, r3: p.r3 }) },
  { step: 'generate-title', label: 'Generate title (r5)', body: () => ({ r4: p.r4 }), stage: 'stage-title' },
  { step: 'compose-characters-prompt', label: 'Compose characters prompt (r6)', body: () => ({ r1: p.r1, r3: p.r3, r5: p.r5 }) },
  { step: 'generate-characters', label: 'Generate characters (r7)', body: () => ({ r6: p.r6, r7: [], r19: 'regenerate' }), stage: 'stage-characters' },
  { step: 'compose-plot-prompt', label: 'Compose plot prompt (r8)', body: () => ({ r1: p.r1, r3: p.r3, r7: p.r7 }) },
  { step: 'generate-scenes', label: 'Generate scenes (r9)', body: () => ({ r8: p.r8 }), stage: 'stage-scenes' },
  { step: 'extract-places', label: 'Extract places (r10)', body: () => ({ r9: p.r9 }) },
  { step: 'compose-location-prompts', label: 'Compose location prompts (r11)', body: () => ({ r1: p.r1, r3: p.r3, r5: p.r5, r10: p.r10 }) },
  { step: 'generate-locations', label: 'Generate locations (r12)', body: () => ({ r11: p.r11, r10: p.r10 }), stage: 'stage-locations' },
  { step: 'match-scenes-to-locations', label: 'Match scenes to locations (r13)', body: () => ({ r9: p.r9, r12: p.r12 }) },
  { step: 'compose-dialogue-prompts', label: 'Compose dialogue prompts (r14)', body: () => ({ r1: p.r1, r3: p.r3, r5: p.r5, r7: p.r7, r9: p.r9, r12: p.r12, r13: p.r13 }) },
  { step: 'generate-dialogues', label: 'Generate dialogue per scene (r15)', body: () => ({ r14: p.r14 }), stage: 'stage-dialogue' },
  { step: 'compose-script', label: 'Assemble script (r16)', body: () => ({ r5: p.r5, r9: p.r9, r12: p.r12, r15: p.r15 }), stage: 'stage-script' },
];
let progress = PIPELINE.map(() => 'pending');

function renderProgress() {
  $('#progress').innerHTML = PIPELINE.map((s, i) => `<li class="${progress[i]}">${s.label}</li>`).join('');
}

async function runPipeline(from = 0) {
  if (!p.r1.trim()) throw new Error('Write a logline first.');
  if (!p.r3.length) throw new Error('Choose a style preset first.');
  progress = PIPELINE.map((_, i) => (i < from ? progress[i] : 'pending'));
  if (from <= 6) { p.r22 = p.r23 = -1; p.r21 = -1; }
  for (let i = from; i < PIPELINE.length; i++) {
    const s = PIPELINE[i];
    progress[i] = 'running'; renderProgress(); status(s.label + '…');
    try { await api(s.step, s.body(), s.stage && S(s.stage)); progress[i] = 'done'; }
    catch (e) { progress[i] = 'error'; renderProgress(); throw e; }
    render();
  }
}

// ---------------- actions for processes 2–8 ----------------
const ACTIONS = {
  // process 2: title alternatives → human select → extract
  'title-candidates': () => guarded('Generating title candidates', async () => {
    if (!p.r4) await api('compose-title-prompt', { r1: p.r1, r3: p.r3 });
    await api('generate-title-candidates', { r4: p.r4 }, S('stage-title'));
  }),
  // process 3: r19 = add | regenerate, loops back to (r6 + r7)
  'char-add': () => characters('add'),
  'char-regenerate': () => characters('regenerate'),
  'char-manual': () => { setArtifact('r7', [...p.r7, { name: 'New character', description: '' }]); save(); render(); },
  // process 4: modified characters → compose plot prompt → regenerate scenes
  'scenes-from-characters': () => guarded('Regenerating scenes', async () => {
    await api('compose-plot-prompt', { r1: p.r1, r3: p.r3, r7: p.r7 });
    await api('generate-scenes', { r8: p.r8 }, S('stage-scenes'));
    status('Scenes regenerated — run "Generate locations & dialogue" to update the rest.');
  }),
  // process 5: modified scenes → compose continuation → expand
  'scenes-continue': () => guarded('Continuing plot', async () => {
    if (!p.r8) await api('compose-plot-prompt', { r1: p.r1, r3: p.r3, r7: p.r7 });
    const { r20 } = await api('compose-plot-continuation-prompt', { r8: p.r8, r9: p.r9 });
    await api('expand-scenes', { r20, r9: p.r9 }, S('stage-scenes'));
  }),
  'scene-manual': () => { setArtifact('r9', [...p.r9, { place: '', plotElement: '', beat: '' }]); save(); render(); },
  'run-from-scenes': () => guarded('Generating locations & dialogue', () => runPipeline(6)),
  // process 8: selected dialogue → extract → compose → expand → replace
  'dialogue-continue': () => guarded('Continuing dialogue', async () => {
    p.r23 = p.r22;
    if (p.r23 < 0) throw new Error('Select a scene in the Dialogue list first.');
    const { r24, r25 } = await api('extract-dialogue', { r14: p.r14, r15: p.r15, r23: p.r23 });
    const { r26 } = await api('compose-dialogue-continuation-prompt', { r24, r25 });
    const { r25: r25_2 } = await api('expand-dialogue', { r26, r25 }, S('stage-dialogue'));
    await api('replace-dialogue', { r15: p.r15, r23: p.r23, r25: r25_2 });
  }),
  'compose-script': () => guarded('Assembling script', () => api('compose-script', { r5: p.r5, r9: p.r9, r12: p.r12, r15: p.r15 }, S('stage-script'))),
  download: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([p.r16], { type: 'text/plain' }));
    a.download = `${(p.r5 || 'script').replace(/[^\w]+/g, '_')}.txt`; a.click();
  },
};

function characters(r19) {
  return guarded(r19 === 'add' ? 'Adding a character' : 'Regenerating cast', async () => {
    p.r19 = r19;
    if (!p.r6) await api('compose-characters-prompt', { r1: p.r1, r3: p.r3, r5: p.r5 });
    await api('generate-characters', { r6: p.r6, r7: p.r7, r19 }, S('stage-characters'));
  });
}

// ---------------- rendering ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function render() {
  if (document.activeElement !== $('#logline')) $('#logline').value = p.r1;
  $('#presets').innerHTML = presets.map((x) => `<button class="preset ${p.r2 === x.id ? 'selected' : ''}" data-preset="${x.id}"><b>${esc(x.name)}</b><span>${esc(x.description)}</span></button>`).join('');
  $('#guidance').innerHTML = p.r3.map((g) => `<li><b>${g.stage}:</b> ${esc(g.text)}</li>`).join('') || '<li>No preset selected.</li>';
  renderProgress();

  // title + candidates (process 2)
  $('#title').textContent = p.r5 || 'Not generated yet.';
  $('#title').classList.toggle('empty', !p.r5);
  $('#title-candidates').innerHTML = p.r17.map((t, i) => `<li><button data-candidate="${i}" title="Use this title">${esc(t)}</button></li>`).join('');
  $('#prompt-r4').textContent = p.r4 || '—';

  // characters (processes 3, 4)
  $('#characters').innerHTML = p.r7.map((c, i) => `<div class="card"><input data-char="${i}" data-field="name" value="${esc(c.name)}" /><textarea data-char="${i}" data-field="description" rows="3">${esc(c.description)}</textarea><button class="ghost small del" data-char-del="${i}">Remove</button></div>`).join('') || '<p class="empty">No characters yet.</p>';
  $('#prompt-r6').textContent = p.r6 || '—';

  // scenes (process 5)
  $('#scenes').innerHTML = p.r9.map((s, i) => `<tr><td>${i + 1}</td>${['place', 'plotElement', 'beat'].map((f) => `<td><textarea rows="${f === 'beat' ? 2 : 1}" data-scene="${i}" data-field="${f}">${esc(s[f])}</textarea></td>`).join('')}<td><button class="ghost small" data-scene-del="${i}" title="Remove scene">✕</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No scenes yet.</td></tr>';
  $('#prompt-r8').textContent = p.r8 || '—';

  // locations (process 6)
  $('#locations').innerHTML = p.r12.map((l, i) => `<li data-loc="${i}" class="${p.r21 === i ? 'selected' : ''}">${esc(l.place)}<small>${esc(l.description)}</small></li>`).join('') || '<li class="empty">No locations yet.</li>';
  const loc = p.r12[p.r21];
  $('#location-label').textContent = loc ? `Editing: ${loc.place}` : 'Select a location to edit it.';
  $('#location-editor').disabled = !loc;
  if (document.activeElement !== $('#location-editor')) $('#location-editor').value = loc ? loc.description : '';

  // dialogues (processes 7, 8)
  $('#dialogues').innerHTML = p.r15.map((d, i) => `<li data-dlg="${i}" class="${p.r22 === i ? 'selected' : ''}">Scene ${i + 1}: ${esc(p.r9[i]?.place || '')}<small>${esc(p.r9[i]?.beat || '')}</small></li>`).join('') || '<li class="empty">No dialogue yet.</li>';
  const dlg = p.r15[p.r22];
  $('#dialogue-label').textContent = dlg != null ? `Editing scene ${p.r22 + 1}` : 'Select a scene to edit its dialogue.';
  $('#dialogue-editor').disabled = dlg == null;
  if (document.activeElement !== $('#dialogue-editor')) $('#dialogue-editor').value = dlg ?? '';
  $('#prompt-r14').textContent = p.r14[p.r22] || '—';

  // script (process 10)
  if (document.activeElement !== $('#script')) $('#script').value = p.r16;

  renderControls();
}

function renderControls() {
  const has = { r1: !!p.r1.trim() && p.r3.length > 0, r5: !!p.r5, r7: p.r7.length > 0, r9: p.r9.length > 0, r15: p.r15.length > 0 };
  const need = { 'title-candidates': has.r1, 'char-add': has.r5, 'char-regenerate': has.r5, 'scenes-from-characters': has.r7, 'scenes-continue': has.r9, 'run-from-scenes': has.r9 && has.r5, 'dialogue-continue': has.r15 && p.r22 >= 0, 'compose-script': has.r15, download: !!p.r16 };
  document.querySelectorAll('[data-action]').forEach((b) => { b.disabled = busy || need[b.dataset.action] === false; });
  document.querySelectorAll('[data-undo]').forEach((b) => { b.disabled = busy || !(p.history[b.dataset.undo] || []).length; });
  $('#run-all').disabled = busy || !has.r1;
  $('#run-all').textContent = p.r16 ? 'Regenerate full script' : 'Generate full script';
}

// ---------------- events ----------------
// Snapshot before a direct edit so Undo restores the pre-edit version (human modify keeps r_n → r_n+1).
let snapshot = null;
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (t.id === 'logline') snapshot = ['r1', clone(p.r1)];
  else if (t.dataset.char) snapshot = ['r7', clone(p.r7)];
  else if (t.dataset.scene) snapshot = ['r9', clone(p.r9)];
  else if (t.id === 'location-editor') snapshot = ['r12', clone(p.r12)];
  else if (t.id === 'dialogue-editor') snapshot = ['r15', clone(p.r15)];
  else if (t.id === 'script') snapshot = ['r16', clone(p.r16)];
  else snapshot = null;
});
document.addEventListener('focusout', () => {
  if (snapshot && JSON.stringify(snapshot[1]) !== JSON.stringify(p[snapshot[0]])) { pushHistory(snapshot[0], snapshot[1]); save(); renderControls(); }
  snapshot = null;
});

document.addEventListener('input', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'logline') p.r1 = t.value; // process 9
  else if (d.char) p.r7[+d.char][d.field] = t.value; // process 4 (modify)
  else if (d.scene) p.r9[+d.scene][d.field] = t.value; // process 5 (modify)
  else if (t.id === 'location-editor') p.r12[p.r21].description = t.value; // process 6
  else if (t.id === 'dialogue-editor') p.r15[p.r22] = t.value; // process 7
  else if (t.id === 'script') p.r16 = t.value; // process 10
  else return;
  save();
  if (t.id === 'logline') renderControls();
});

document.addEventListener('click', (e) => {
  const t = e.target.closest('button, li');
  if (!t || (t.tagName === 'BUTTON' && t.disabled)) return;
  const d = t.dataset;
  if (d.action) return ACTIONS[d.action]();
  if (d.undo) { const h = p.history[d.undo]; if (h?.length) { p[d.undo] = h.pop(); save(); render(); } return; }
  if (d.preset) { // process 1: [human select] r2 → r3
    return guarded('Selecting preset', async () => { p.r2 = d.preset; await api('select-preset', { r2: d.preset }); });
  }
  if (d.candidate != null) { // process 2: [human select] r18 → [tool extract] r5_2
    return guarded('Choosing title', () => api('pick-candidate', { r17: p.r17, r18: +d.candidate }));
  }
  if (d.charDel != null) { setArtifact('r7', p.r7.filter((_, i) => i !== +d.charDel)); save(); return render(); }
  if (d.sceneDel != null) { setArtifact('r9', p.r9.filter((_, i) => i !== +d.sceneDel)); save(); return render(); }
  if (d.loc != null) { p.r21 = +d.loc; save(); return render(); } // process 6 select
  if (d.dlg != null) { p.r22 = +d.dlg; save(); return render(); } // process 7 select
});

$('#run-all').addEventListener('click', () => guarded('Generating', () => runPipeline(0)));
$('#new-project').addEventListener('click', () => {
  if (!confirm('Start a new project? The current one will be cleared.')) return;
  p = empty(); progress = PIPELINE.map(() => 'pending'); save(); render();
});

presets = await (await fetch('/api/presets')).json();
render();
