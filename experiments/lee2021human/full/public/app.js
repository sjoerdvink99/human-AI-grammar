// Web interface (tool_4 visualization + human steps of processes 3 and 4).

const $app = document.getElementById('app');
const S = {
  tab: 'patients',
  state: null,          // /api/state
  patientId: null,
  patient: null,        // patientView from the server
  selected_feature: null,
  metric: 'hand_height',
  draft: {},            // therapist assessment draft
  pending: {},          // loading flags
  trainResult: null,
};

// ------------------------------------------------------------------ helpers
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const svgNS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
  for (const c of children.flat()) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const fmt = (v, d = 2) => (v === null || v === undefined ? '—' : Number.isInteger(v) ? String(v) : typeof v === 'number' ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d)) : v);
const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const ratingBadge = (r) => h('span', { class: `badge r${r}` }, S.state?.catalog.rating_labels[r] ?? r);
const dimLabel = (d) => S.state?.catalog.dimension_labels[d] || d;

function toast(msg, error = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast${error ? ' error' : ''}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), error ? 7000 : 3000);
}

async function api(path, body, opts = {}) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': opts.type || 'application/json' }, body: opts.type ? body : JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

async function withPending(key, fn) {
  S.pending[key] = true; render();
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { S.pending[key] = false; render(); }
}

const loading = (text) => h('span', { class: 'loading' }, h('span', { class: 'spinner' }), text);
const readFile = (input) => new Promise((resolve, reject) => {
  const f = input.files?.[0];
  if (!f) return reject(new Error('choose a file'));
  const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsText(f);
});

// ------------------------------------------------------------------ data loading
async function refreshState() { S.state = await api('/api/state'); }
async function openPatient(id) {
  keptT = 0;
  history.replaceState(null, '', `#patient=${id}`);
  S.patientId = id; S.selected_feature = null; S.draft = {};
  S.patient = await api(`/api/patients/${id}`);
  render();
}

// ------------------------------------------------------------------ render root
function render() {
  document.querySelectorAll('.topbar .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab));
  stopReplay();
  $app.replaceChildren(S.tab === 'model' ? renderModelTab() : renderPatientsTab());
  startReplay();
}
document.querySelectorAll('.topbar .tab').forEach((b) => b.addEventListener('click', () => { S.tab = b.dataset.tab; render(); }));

// ================================================================== Process 1 — model tab
function renderModelTab() {
  const t = S.state.training, m = S.state.model;
  const motionsInput = h('input', { type: 'file', accept: '.csv' });
  const annInput = h('input', { type: 'file', accept: '.csv' });
  const trainingPanel = h('div', { class: 'panel' },
    h('h2', {}, '1 · Training data'),
    h('p', { class: 'muted' }, 'Recorded rehabilitation motions (training_motions) with therapist annotations (training_annotations, 0–2 per dimension).'),
    t ? h('p', {}, h('strong', {}, `${t.recordings} recordings`), ` · ${t.source}`) : h('p', { class: 'muted' }, 'No training set loaded.'),
    h('div', { class: 'row' },
      h('button', { onclick: () => withPending('demo', async () => { await api('/api/training/demo', {}); await refreshState(); toast('Demo training set loaded'); }) }, 'Load demo training set'),
    ),
    h('details', {}, h('summary', { class: 'small muted' }, 'Upload CSV instead'),
      h('div', { class: 'stack small', style: 'margin-top:8px' },
        h('label', {}, 'Motions CSV (recording_id, side, t, <joint>_x/_y/_z …) ', motionsInput),
        h('label', {}, 'Annotations CSV (recording_id, range_of_motion, smoothness, compensation) ', annInput),
        h('button', { onclick: () => withPending('upload', async () => {
          await api('/api/training/upload', { motions_csv: await readFile(motionsInput), annotations_csv: await readFile(annInput) });
          await refreshState(); toast('Training set uploaded');
        }) }, 'Upload'))),
    t ? annotationSummary(t.annotations) : null,
  );
  const trainPanel = h('div', { class: 'panel' },
    h('h2', {}, '2 · Extract features and train'),
    h('p', { class: 'muted' }, 'Kinematic feature extraction (tool) followed by model training (model).'),
    S.pending.train || S.state.busy.includes('train')
      ? loading('Extracting features and training the assessment model… (model call, may take a minute)')
      : h('button', { class: 'primary', disabled: !t, onclick: () => withPending('train', async () => {
        S.trainResult = await api('/api/train', {}); await refreshState(); toast('Assessment model trained');
      }) }, m ? 'Retrain assessment model' : 'Train assessment model'),
    t?.features ? featureTable(t.features) : null,
  );
  return h('div', { class: 'stack' }, h('div', { class: 'cols3', style: 'grid-template-columns: 1fr 2fr' }, trainingPanel, trainPanel), m ? modelPanel(m) : null);
}

function annotationSummary(ann) {
  const dims = ann.columns.slice(1);
  return h('table', { class: 'small', style: 'margin-top:10px' },
    h('tr', {}, h('th', {}, 'Annotation'), [0, 1, 2].map((r) => h('th', {}, ratingBadge(r)))),
    dims.map((d, i) => h('tr', {}, h('td', {}, dimLabel(d)), [0, 1, 2].map((r) => h('td', {}, ann.rows.filter((row) => row[i + 1] === r).length)))));
}

function featureTable(tab) {
  return h('details', { style: 'margin-top:12px' }, h('summary', {}, `training_features: ${tab.rows.length} recordings × ${(tab.columns.length - 1) / 2} features (affected value and ratio)`),
    h('div', { class: 'scroll' }, h('table', { class: 'small' }, h('tr', {}, tab.columns.map((c) => h('th', {}, c.replace(/_/g, ' ')))),
      tab.rows.map((r) => h('tr', {}, r.map((v) => h('td', {}, fmt(v))))))));
}

function modelPanel(m) {
  const feats = S.state.catalog.features;
  return h('div', { class: 'panel' },
    h('h2', {}, 'Assessment model'),
    h('p', { class: 'muted small' }, `Trained ${new Date(m.trained_at).toLocaleString()} on ${m.n_recordings} recordings.`),
    m.summary ? h('p', {}, m.summary) : null,
    h('div', { class: 'cols3' }, Object.entries(m.dimensions).map(([d, v]) => h('div', {},
      h('h3', {}, `${dimLabel(d)} weights`),
      h('div', { class: 'weights' }, Object.entries(v.weights).sort((a, b) => b[1] - a[1]).map(([f, w]) => [
        h('span', {}, feats[f]?.label || f), h('div', { class: 'bar' }, h('div', { style: `width:${w * 100}%;background:var(--ml)` })), h('span', {}, w.toFixed(2))])),
      h('p', { class: 'small muted' }, v.rationale)))),
    h('details', {}, h('summary', { class: 'small' }, 'Reference values (poor → good)'),
      h('table', { class: 'small' }, h('tr', {}, h('th', {}, 'Feature'), h('th', {}, 'Basis'), h('th', {}, 'Poor (0)'), h('th', {}, 'Good (2)')),
        Object.entries(m.references).map(([f, r]) => h('tr', {}, h('td', {}, feats[f]?.label || f), h('td', {}, r.basis), h('td', {}, fmt(r.poor)), h('td', {}, fmt(r.good)))))),
  );
}

// ================================================================== Patients tab
function renderPatientsTab() {
  const list = h('div', { class: 'panel patient-list stack' },
    h('h2', {}, 'Patients'),
    S.state.patients.length ? null : h('p', { class: 'muted small' }, 'No patients yet.'),
    h('div', {}, S.state.patients.map((p) => h('div', { class: `item${p.id === S.patientId ? ' active' : ''}`, onclick: () => openPatient(p.id) },
      h('div', {}, h('strong', {}, p.name), h('span', { class: 'muted small' }, ` · ${p.affected_side} affected`)),
      h('div', { class: 'small muted' }, p.ratings ? Object.values(p.ratings).map((r) => ratingBadge(r)) : 'not analyzed')))),
    h('button', { onclick: () => withPending('demoP', async () => { await api('/api/patients/demo', {}); await refreshState(); }) }, 'Add demo patients'),
    newPatientForm(),
  );
  return h('div', { class: 'layout' }, list, S.patient ? renderPatient(S.patient) : h('div', { class: 'panel muted' }, 'Select a patient.'));
}

function newPatientForm() {
  const name = h('input', { placeholder: 'Name' });
  const side = h('select', {}, h('option', { value: 'left' }, 'left affected'), h('option', { value: 'right' }, 'right affected'));
  const aff = h('input', { type: 'file', accept: '.csv' });
  const unaff = h('input', { type: 'file', accept: '.csv' });
  return h('details', {}, h('summary', { class: 'small' }, 'New patient from CSV'),
    h('div', { class: 'stack small', style: 'gap:6px;margin-top:6px' }, name, side,
      h('label', {}, 'Affected side motion ', aff), h('label', {}, 'Unaffected side motion ', unaff),
      h('button', { onclick: () => withPending('newP', async () => {
        const p = await api('/api/patients', { name: name.value, affected_side: side.value, affected_csv: await readFile(aff), unaffected_csv: await readFile(unaff) });
        await refreshState(); await openPatient(p.id);
      }) }, 'Create')));
}

function renderPatient(p) {
  const v = p.analysis_view;
  const analyzing = S.pending.analyze || S.state.busy.includes(`analyze:${p.id}`);
  const header = h('div', { class: 'panel row', style: 'justify-content:space-between' },
    h('div', {}, h('h2', { style: 'margin:0' }, p.name), h('span', { class: 'muted' }, `${p.exercise} · ${p.affected_side} side affected`)),
    h('div', { class: 'row' },
      videoUpload(p),
      analyzing ? loading('Analyzing: extracting features, selecting salient features, predicting quality…')
        : h('button', { class: 'primary', disabled: !S.state.model, title: S.state.model ? '' : 'Train the assessment model first',
          onclick: () => withPending('analyze', async () => { S.patient = await api(`/api/patients/${p.id}/analyze`, {}); S.selected_feature = null; await refreshState(); }) },
        v ? 'Re-analyze' : 'Analyze exercise')));
  if (!v) {
    return h('div', { class: 'stack' }, header,
      h('div', { class: 'panel' }, h('h3', {}, 'Recorded exercise'), replayPanel(p, null),
        !S.state.model ? h('p', { class: 'muted' }, 'No assessment model yet — train it in the “Assessment model” tab.') : null));
  }
  return h('div', { class: 'stack' }, header,
    h('div', { class: 'grid' },
      h('div', { class: 'panel' }, h('h3', {}, 'Exercise'), replayPanel(p, v)),
      h('div', { class: 'panel' }, h('h3', {}, 'Predicted motion quality'), predictionsPanel(v)),
      h('div', { class: 'stack', style: 'grid-row: span 2' }, refinePanel(p, v), rulesPanel(p, v)),
      h('div', { class: 'panel span2' }, h('h3', {}, 'Affected vs unaffected features'), salientChips(v), featureComparison(v)),
      h('div', { class: 'panel span2' }, trajectoryPanel(v)),
      h('div', { class: 'panel' }, assessmentPanel(p, v)),
    ));
}

function videoUpload(p) {
  const input = h('input', { type: 'file', accept: 'video/mp4,video/webm,video/quicktime', class: 'hidden', onchange: () => withPending('video', async () => {
    const f = input.files[0];
    S.patient = await api(`/api/patients/${p.id}/video`, f, { type: f.type });
    toast('Video attached');
  }) });
  return h('label', { class: 'small muted', style: 'cursor:pointer' }, input, p.has_video ? 'Replace video' : 'Attach video');
}

// ------------------------------------------------------------------ exercise video / skeleton replay
let replay = null;
function replayPanel(p, v) {
  const canvas = h('canvas', { width: 560, height: 300 });
  const slider = h('input', { type: 'range', min: 0, max: 1000, value: 0, style: 'flex:1' });
  const playBtn = h('button', {}, 'Pause');
  const motions = p.motion_preview;
  const dur = Math.max(motions.affected.rows.at(-1)[0], motions.unaffected.rows.at(-1)[0]);
  const video = p.has_video && v?.video ? h('video', { src: v.video, controls: true, muted: true, loop: true }) : null;
  replay = { canvas, slider, playBtn, motions, dur, video, t: keptT % (dur + 0.5), playing: true, last: null };
  playBtn.onclick = () => { replay.playing = !replay.playing; playBtn.textContent = replay.playing ? 'Pause' : 'Play'; if (video) replay.playing ? video.play() : video.pause(); };
  slider.oninput = () => { replay.t = (slider.value / 1000) * dur; if (video) video.currentTime = Math.min(video.duration || 0, replay.t); };
  return h('div', { class: 'stack', style: 'gap:8px' },
    video,
    canvas,
    h('div', { class: 'row' }, playBtn, slider),
    h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--affected)' }), 'affected'), h('span', {}, h('i', { style: 'background:var(--unaffected)' }), 'unaffected'),
      h('span', { class: 'muted' }, video ? 'Video with skeleton replay of the recorded joint positions (side view)' : 'Skeleton replay of the recorded joint positions (side view); attach a video to show it here')));
}

function frameAt(motion, t) {
  const rows = motion.rows;
  let i = rows.findIndex((r) => r[0] >= t);
  if (i < 0) i = rows.length - 1;
  const r = rows[i];
  const c = motion.columns;
  const j = (name) => [r[c.indexOf(`${name}_x`)], r[c.indexOf(`${name}_y`)], r[c.indexOf(`${name}_z`)]];
  return { head: j('head'), ss: j('spine_shoulder'), sb: j('spine_base'), sh: j('shoulder'), el: j('elbow'), wr: j('wrist') };
}

function drawSkeleton(ctx, f, ox, color, label) {
  const X = (p) => ox + p[2] * 220, Y = (p) => 290 - (p[1] - 0.8) * 190;
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 4; ctx.lineCap = 'round';
  const line = (...pts) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); ctx.stroke(); };
  line(f.sb, f.ss, f.head); line(f.ss, f.sh, f.el, f.wr);
  ctx.beginPath(); ctx.arc(X(f.head), Y(f.head), 12, 0, 7); ctx.stroke();
  [f.sh, f.el, f.wr].forEach((p) => { ctx.beginPath(); ctx.arc(X(p), Y(p), 4, 0, 7); ctx.fill(); });
  ctx.fillStyle = '#667085'; ctx.font = '12px sans-serif'; ctx.fillText(label, ox - 60, 18);
}

function drawReplay() {
  if (!replay) return;
  const { canvas, motions } = replay;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#e3e6ec'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 290 - 0.7 * 190); ctx.lineTo(canvas.width, 290 - 0.7 * 190); ctx.stroke();
  drawSkeleton(ctx, frameAt(motions.affected, replay.t), 150, '#d9534f', 'Affected');
  drawSkeleton(ctx, frameAt(motions.unaffected, replay.t), 420, '#3a7bd5', 'Unaffected');
  ctx.fillStyle = '#667085'; ctx.fillText(`t = ${replay.t.toFixed(2)} s`, canvas.width - 80, canvas.height - 8);
  replay.slider.value = String(Math.round((replay.t / replay.dur) * 1000));
  const cursor = document.getElementById('traj-cursor');
  if (cursor && traj) { const x = traj.x(replay.t); cursor.setAttribute('x1', x); cursor.setAttribute('x2', x); }
}

let raf = null;
function startReplay() {
  if (!replay || !replay.canvas.isConnected) { replay = null; return; }
  const tick = (now) => {
    if (!replay) return;
    if (replay.video && !replay.video.paused) replay.t = replay.video.currentTime % (replay.dur + 0.5);
    else if (replay.playing && replay.last !== null) replay.t = (replay.t + (now - replay.last) / 1000) % (replay.dur + 0.5);
    replay.last = now;
    drawReplay();
    raf = requestAnimationFrame(tick);
  };
  if (replay.video) replay.video.play().catch(() => {});
  raf = requestAnimationFrame(tick);
}
let keptT = 0;
function stopReplay() { if (raf) cancelAnimationFrame(raf); raf = null; if (replay) keptT = replay.t; replay = null; }

// ------------------------------------------------------------------ predictions (ml_scores, rule_scores, hybrid_scores, quality_predictions)
function predictionsPanel(v) {
  const prev = v.rounds.length > 1 ? v.rounds.at(-2) : null;
  const bar = (label, val, color) => [h('span', { class: 'muted' }, label),
    h('div', { class: 'bar' }, val === null ? null : h('div', { style: `width:${val * 100}%;background:${color}` })),
    h('span', {}, val === null ? 'n/a' : pct(val))];
  return h('div', {},
    v.predictions.map((p) => {
      const delta = prev ? p.hybrid - prev.hybrid_scores[p.dimension] : 0;
      return h('div', { class: 'pred' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('strong', {}, p.label),
          h('span', {}, Math.abs(delta) > 1e-6 ? h('span', { class: delta > 0 ? 'ok small' : 'fail small' }, `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta * 100).toFixed(0)} pts  `) : null, ratingBadge(p.rating))),
        h('div', { class: 'bars' }, bar('Model', p.ml, 'var(--ml)'), bar('Rules', p.rule, 'var(--rule)'), bar('Hybrid', p.hybrid, 'var(--hybrid)')),
        p.ml_explanation ? h('div', { class: 'small muted', style: 'margin-top:4px' }, p.ml_explanation) : null);
    }),
    h('p', { class: 'small muted' }, `Hybrid = ${v.ml_weight} × model + ${1 - v.ml_weight} × rules (rules score = share of satisfied rules). Rules version v${v.rules_version}.`));
}

// ------------------------------------------------------------------ feature comparison (+ human select)
function salientChips(v) {
  const sal = v.features.filter((f) => f.salient);
  return h('div', { style: 'margin-bottom:8px' }, h('span', { class: 'small muted' }, 'Salient features selected by the model: '),
    sal.map((f) => h('span', { class: 'chip', title: f.salient.reason, onclick: () => selectFeature(f.feature) }, `★ ${f.label}`)));
}

function selectFeature(f) { S.selected_feature = S.selected_feature === f ? null : f; render(); }

function ratioBar(f) {
  if (f.ratio === null) return h('span', { class: 'muted' }, '—');
  const w = Math.max(0, Math.min(1.6, f.ratio)) / 1.6;
  const good = f.higher_is_better ? f.ratio >= 0.85 : f.ratio <= 1.2;
  return h('div', { class: 'ratio-cell' }, h('div', { class: 'ratio-bar' }, h('div', { style: `width:${w * 100}%;background:${good ? 'var(--good)' : 'var(--bad)'}` }), h('span', { style: `left:${100 / 1.6}%` })), fmt(f.ratio));
}

function featureComparison(v) {
  return h('table', {},
    h('tr', {}, h('th', {}, ''), h('th', {}, 'Feature'), h('th', {}, 'Dimension'), h('th', { style: 'color:var(--affected)' }, 'Affected'), h('th', { style: 'color:var(--unaffected)' }, 'Unaffected'), h('th', {}, 'Ratio'), h('th', {}, 'Rule')),
    v.features.map((f) => h('tr', { class: `clickable${S.selected_feature === f.feature ? ' selected' : ''}${f.rule ? '' : ' excluded'}`, onclick: () => selectFeature(f.feature), title: f.salient?.reason || 'Click to give feedback on this feature' },
      h('td', { class: 'star' }, f.salient ? '★' : ''),
      h('td', {}, f.label, f.unit ? h('span', { class: 'muted small' }, ` (${f.unit})`) : null),
      h('td', { class: 'small' }, dimLabel(f.dimension)),
      h('td', {}, fmt(f.affected)), h('td', {}, fmt(f.unaffected)), h('td', {}, ratioBar(f)),
      h('td', { class: 'small' }, f.rule ? [h('span', { class: f.rule.satisfied ? 'ok' : 'fail' }, f.rule.satisfied ? '✓ ' : '✗ '), `${f.rule.basis} ${f.rule.op} ${f.rule.threshold}`] : h('span', { class: 'muted' }, 'not in rules')))));
}

// ------------------------------------------------------------------ process 4: human select → human specify (feature_feedback)
function refinePanel(p, v) {
  const f = v.features.find((x) => x.feature === S.selected_feature);
  const panel = h('div', { class: 'panel' }, h('h3', {}, 'Refine assessment'));
  if (!f) { panel.append(h('p', { class: 'muted small' }, 'Select a feature in the comparison table (or a ★ salient chip) to include it in the rules, remove it, or change its threshold.')); return panel; }
  const thr = h('input', { type: 'number', step: 'any', style: 'width:100px', value: f.rule ? f.rule.threshold : f.default_rule.threshold });
  const send = (feature_feedback) => withPending('refine', async () => {
    S.patient = await api(`/api/patients/${p.id}/feedback`, feature_feedback);
    await refreshState();
    toast(`Rules updated to v${S.patient.assessment_rules.version}; hybrid predictions recomputed`);
  });
  const basisText = (b) => (b === 'ratio' ? 'affected / unaffected ratio' : 'affected value');
  panel.append(h('div', { class: 'feedback-box stack', style: 'gap:8px' },
    h('div', {}, h('strong', {}, f.label), h('span', { class: 'muted small' }, ` · ${dimLabel(f.dimension)}`)),
    h('div', { class: 'small' }, `Affected ${fmt(f.affected)} · unaffected ${fmt(f.unaffected)} · ratio ${fmt(f.ratio)}`),
    f.salient ? h('div', { class: 'small' }, h('span', { class: 'star' }, '★ '), f.salient.reason) : null,
    f.rule
      ? [h('div', { class: 'small' }, 'Current rule: ', h('code', {}, `${f.rule.basis}(${f.feature}) ${f.rule.op} ${f.rule.threshold}`), ' → ', h('span', { class: f.rule.satisfied ? 'ok' : 'fail' }, f.rule.satisfied ? 'satisfied' : 'not satisfied')),
        h('div', { class: 'row small' }, `Threshold on ${basisText(f.rule.basis)} (${f.rule.op})`, thr,
          h('button', { class: 'primary', disabled: S.pending.refine, onclick: () => send({ feature: f.feature, action: 'threshold', threshold: Number(thr.value) }) }, 'Change threshold')),
        h('button', { disabled: S.pending.refine, onclick: () => send({ feature: f.feature, action: 'remove' }) }, 'Remove from rules')]
      : [h('div', { class: 'small muted' }, 'This feature is not used by the rules.'),
        h('div', { class: 'row small' }, `Include with ${basisText(f.default_rule.basis)} ${f.default_rule.op}`, thr,
          h('button', { class: 'primary', disabled: S.pending.refine, onclick: () => send({ feature: f.feature, action: 'include', threshold: Number(thr.value) }) }, 'Include in rules'))],
    S.pending.refine ? loading('Updating rules and recomputing…') : null));
  return panel;
}

// ------------------------------------------------------------------ assessment_rules (formal) + rounds history
function highlightRules(text, selected) {
  return text.split('\n').map((line) => {
    if (line.trim().startsWith('#')) return `<span class="cm">${esc(line)}</span>`;
    const m = /^(\s*)([a-z_]+)(\s*:\s*)(affected|ratio)\((\w+)\)(\s*)(>=|<=|>|<)(\s*)(-?[\d.]+)\s*$/.exec(line);
    if (!m) return esc(line);
    const html = `${m[1]}<span class="dim">${m[2]}</span>${m[3]}<span class="fn">${m[4]}</span>(<span class="ft">${m[5]}</span>)${m[6]}<span class="op">${esc(m[7])}</span>${m[8]}<span class="num">${m[9]}</span>`;
    return m[5] === selected ? `<span class="hl">${html}</span>` : html;
  }).join('\n');
}

function describeFeedback(fb) {
  if (!fb) return 'initial rules';
  const label = S.state.catalog.features[fb.feature]?.label || fb.feature;
  if (fb.action === 'revert') return `revert to v${fb.version}`;
  if (fb.action === 'threshold') return `${label}: threshold → ${fb.threshold}`;
  return `${fb.action} ${label}`;
}

function rulesPanel(p, v) {
  return h('div', { class: 'panel' },
    h('h3', {}, `Assessment rules · v${p.assessment_rules.version}`),
    h('div', { class: 'code', html: highlightRules(p.assessment_rules.text, S.selected_feature) }),
    h('h3', { style: 'margin-top:14px' }, 'Refinement rounds'),
    h('div', { class: 'scroll' }, h('table', { class: 'small' },
      h('tr', {}, h('th', {}, 'Rules'), h('th', {}, 'Feedback'), v.predictions.map((pr) => h('th', { title: pr.label }, pr.label.split(' ')[0])), h('th', {}, '')),
      [...v.rounds].reverse().map((r, i) => h('tr', {},
        h('td', {}, `v${r.rules_version}`),
        h('td', {}, describeFeedback(r.feedback)),
        Object.keys(r.ratings).map((d) => h('td', {}, h('span', { class: `badge r${r.ratings[d]}`, title: pct(r.hybrid_scores[d]) }, pct(r.hybrid_scores[d])))),
        h('td', {}, i === 0 ? h('span', { class: 'muted' }, 'current') : h('button', { class: 'small', disabled: S.pending.refine, onclick: () => withPending('refine', async () => {
          S.patient = await api(`/api/patients/${p.id}/feedback`, { action: 'revert', version: r.rules_version }); await refreshState();
        }) }, 'Revert')))))));
}

// ------------------------------------------------------------------ joint trajectories
let traj = null;
function trajectoryPanel(v) {
  const metrics = { hand_height: 'Hand height above shoulder (m)', shoulder_flexion: 'Shoulder flexion (°)', trunk_lean: 'Trunk forward lean (°)' };
  const W = 900, H = 220, P = { l: 44, r: 10, t: 10, b: 26 };
  const a = v.trajectories.affected, u = v.trajectories.unaffected;
  const ys = [...a[S.metric], ...u[S.metric]];
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (y1 - y0 < 1e-6) { y0 -= 1; y1 += 1; }
  const tMax = Math.max(a.t.at(-1), u.t.at(-1));
  const x = (t) => P.l + (t / tMax) * (W - P.l - P.r);
  const y = (val) => H - P.b - ((val - y0) / (y1 - y0)) * (H - P.t - P.b);
  traj = { x };
  const path = (tr) => tr.t.map((t, i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(tr[S.metric][i]).toFixed(1)}`).join('');
  const ticks = 4;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', style: 'max-height:260px' },
    Array.from({ length: ticks + 1 }, (_, i) => { const val = y0 + ((y1 - y0) * i) / ticks; return [s('line', { x1: P.l, x2: W - P.r, y1: y(val), y2: y(val), stroke: '#eef0f4' }), s('text', { x: P.l - 6, y: y(val) + 4, 'text-anchor': 'end', 'font-size': 10, fill: '#667085' }, fmt(val))]; }),
    Array.from({ length: Math.floor(tMax) + 1 }, (_, i) => s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', 'font-size': 10, fill: '#667085' }, `${i}s`)),
    s('path', { d: path(u), fill: 'none', stroke: '#3a7bd5', 'stroke-width': 2 }),
    s('path', { d: path(a), fill: 'none', stroke: '#d9534f', 'stroke-width': 2 }),
    s('line', { id: 'traj-cursor', x1: P.l, x2: P.l, y1: P.t, y2: H - P.b, stroke: '#1d2433', 'stroke-dasharray': '3 3' }));
  return h('div', {},
    h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', { style: 'margin:0' }, 'Joint trajectories'),
      h('div', { class: 'seg' }, Object.entries(metrics).map(([k, label]) => h('button', { class: S.metric === k ? 'on' : '', onclick: () => { S.metric = k; render(); } }, label.split(' (')[0])))),
    h('div', { class: 'small muted' }, metrics[S.metric]),
    svg,
    h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--affected)' }), 'affected'), h('span', {}, h('i', { style: 'background:var(--unaffected)' }), 'unaffected')));
}

// ------------------------------------------------------------------ process 3: therapist assessment (human assign)
function assessmentPanel(p, v) {
  const labels = S.state.catalog.rating_labels;
  const note = h('textarea', { rows: 2, style: 'width:100%', placeholder: 'Clinical note (optional)', oninput: (e) => { S.draft.note = e.target.value; } });
  note.value = S.draft.note || '';
  const complete = v.predictions.every((pr) => S.draft[pr.dimension] !== undefined);
  return h('div', { class: 'stack', style: 'gap:8px' },
    h('h3', {}, 'Therapist assessment'),
    v.predictions.map((pr) => h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', {}, pr.label),
      h('div', { class: 'seg' }, [0, 1, 2].map((r) => h('button', { class: S.draft[pr.dimension] === r ? 'on' : '', title: labels[r], onclick: () => { S.draft[pr.dimension] = r; render(); } }, `${r} ${labels[r].split(' ')[0]}`))))),
    note,
    h('button', { class: 'primary', disabled: !complete || S.pending.assess, onclick: () => withPending('assess', async () => {
      const ratings = Object.fromEntries(v.predictions.map((pr) => [pr.dimension, S.draft[pr.dimension]]));
      S.patient = await api(`/api/patients/${p.id}/assessment`, { ratings, note: S.draft.note || '' });
      S.draft = {}; await refreshState(); toast('Assessment saved');
    }) }, 'Save assessment'),
    p.assessments.length ? h('table', { class: 'small' },
      h('tr', {}, h('th', {}, 'Saved'), v.predictions.map((pr) => h('th', {}, pr.label.split(' ')[0]))),
      [...p.assessments].reverse().map((a) => h('tr', { title: a.note },
        h('td', {}, new Date(a.created).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })),
        v.predictions.map((pr) => h('td', {}, ratingBadge(a.ratings[pr.dimension]), a.ratings[pr.dimension] !== a.predicted[pr.dimension] ? h('span', { class: 'muted', title: 'predicted rating at the time' }, ` (pred ${a.predicted[pr.dimension]})`) : null))))) : null);
}

// ------------------------------------------------------------------ boot
(async () => {
  try {
    await refreshState();
    const fromHash = /patient=([\w-]+)/.exec(location.hash)?.[1];
    if (/tab=model/.test(location.hash)) S.tab = 'model';
    const first = S.state.patients.find((p) => p.id === fromHash) || S.state.patients[0];
    if (first) await openPatient(first.id); else render();
  } catch (e) { toast(e.message, true); }
})();
