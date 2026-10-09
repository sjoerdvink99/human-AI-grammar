// System X frontend. Names follow the design identifiers (frames, audio_clips, candidate_boxes, …).
import { decomposeVideo, spectrogramImage, playClip } from './decompose.js';
import {
  SOUND_CLASSES, selectSoundingBoxes, composeFrameAnnotation, addKeyframeAnnotation, setFrameAnnotation,
  predictKeyframes, evaluateConsistency, selectNextKeyframe, expandKeyframes, trackToNextFrame, clampBox,
} from './shared/tools.js';

const $ = (s) => document.querySelector(s);
let activeTab = 'annotate';
const COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16'];

const state = {
  videoFile: null, projectKey: null, fps: 2,
  frames: [],            // frames_1*
  audioClips: [],        // audio_clips_1*
  current: 0,            // index of frame_1 / audio_clip_1 (tool select)
  detections: {},        // per frame: candidate_boxes, object_types, sound_predictions, candidates (scores)
  chosenBox: null,       // chosen_box_1 (candidate id)
  chosenSound: null,     // chosen_sound_1
  manualBox: null,       // manual_box_1
  drawing: false,
  keyframes: [],         // keyframe_annotations_1*
  frameAnnotations: [],  // frame_annotations_N* (array indexed by frame)
  faVersion: 1, history: [],
  propagation: null,     // {predicted, evaluation, nextKeyframe}
  step: null,            // {proposal} next_frame_annotation_1 under review
  selectedFrame: null,   // selected_frame_1 / selected_frame_2
  params: null,
};

// ---------------- API ----------------
async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function setStatus(s) { $('#status').textContent = s; }

// ---------------- drawing helpers ----------------
function drawFrame(canvas, frame, overlays = []) {
  const img = frame.img;
  const W = img.naturalWidth || 640, H = img.naturalHeight || 360;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, W, H);
  for (const o of overlays) drawBox(ctx, W, H, o);
}
function drawBox(ctx, W, H, { box, color = '#22c55e', label, dashed, width = 3 }) {
  if (!box) return;
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = width;
  if (dashed) ctx.setLineDash([8, 6]);
  ctx.strokeRect(box.x * W, box.y * H, box.w * W, box.h * H);
  if (label) {
    ctx.font = 'bold 15px system-ui'; const tw = ctx.measureText(label).width;
    ctx.fillStyle = color; ctx.fillRect(box.x * W, Math.max(0, box.y * H - 20), tw + 10, 20);
    ctx.fillStyle = '#fff'; ctx.fillText(label, box.x * W + 5, Math.max(15, box.y * H - 5));
  }
  ctx.restore();
}
/** Frame with numbered candidate boxes, sent to model_2 / model_3. */
function markedFrame(frame, boxes) {
  const c = document.createElement('canvas');
  drawFrame(c, frame, boxes.map((b, i) => ({ box: b, color: COLORS[i % COLORS.length], label: '#' + b.id })));
  return c.toDataURL('image/jpeg', 0.85);
}
function canvasPoint(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}
/** Drag-to-draw a box on a canvas. Calls onBox(box) on release. Returns a cancel fn. */
function enableBoxDrawing(canvas, onMove, onBox) {
  let start = null;
  const down = (e) => { start = canvasPoint(canvas, e); };
  const move = (e) => { if (!start) return; const p = canvasPoint(canvas, e); onMove(rectOf(start, p)); };
  const up = (e) => { if (!start) return; const b = clampBox(rectOf(start, canvasPoint(canvas, e))); start = null; if (b) onBox(b); };
  canvas.addEventListener('mousedown', down); canvas.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  return () => { canvas.removeEventListener('mousedown', down); canvas.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
}
const rectOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
const fmtSound = (s) => (s || '').replace(/_/g, ' ');
function fillSoundSelect(sel, options, value) {
  sel.innerHTML = options.map((s) => `<option value="${s}">${fmtSound(s)}</option>`).join('');
  if (value) sel.value = value;
}

// ---------------- Process 1: tool decompose ----------------
$('#file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  state.videoFile = file;
  state.fps = Number($('#fps').value);
  setStatus('Decomposing video…');
  try {
    const out = await decomposeVideo(file, { fps: state.fps, onProgress: setStatus });
    Object.assign(state, {
      frames: out.frames, audioClips: out.audioClips, fps: out.fps, current: 0, detections: {}, keyframes: [],
      frameAnnotations: new Array(out.frames.length).fill(null), faVersion: 1, history: [], propagation: null, step: null, selectedFrame: null,
    });
    state.projectKey = `${file.name}-${file.size}-${$('#fps').value}`;
    $('#player-video').src = URL.createObjectURL(file);
    await Promise.all(out.frames.map((f) => f.img.decode().catch(() => {})));
    await loadProject();
    setStatus(`${out.frames.length} frames at ${out.fps.toFixed(2)} fps, ${out.duration.toFixed(1)} s${out.hasAudio ? '' : ' — no audio track found'}`);
    $('#detect').disabled = false; $('#export').disabled = false;
    if (state.propagation?.nextKeyframe != null) state.current = state.propagation.nextKeyframe;
    else state.current = Math.floor(out.frames.length / 2);
    renderAll();
  } catch (err) { setStatus('Error: ' + err.message); }
});

// ---------------- Process 1: tool select (frame_1 + audio_clip_1) ----------------
function selectFrame(i) {
  if (!state.frames.length) return;
  state.current = Math.max(0, Math.min(state.frames.length - 1, i));
  state.chosenBox = null; state.chosenSound = null; state.manualBox = null; stopDrawing();
  if (state.step && state.step.proposal.frame !== state.current) state.step = null;
  renderAnnotate(); renderTimeline();
}
$('#play-clip').onclick = () => state.audioClips[state.current] && playClip(state.audioClips[state.current]);
$('#prev').onclick = () => selectFrame(state.current - 1);
$('#next').onclick = () => selectFrame(state.current + 1);

// ---------------- Process 1: model_1 extract -> model_2 assign -> model_3 evaluate -> tool select ----------------
const PIPE = [
  ['extract', 'model_1 extract: detect candidate objects'],
  ['assign', 'model_2 assign: predict each object\'s sound'],
  ['evaluate', 'model_3 evaluate: score sound sources'],
];
function renderPipeline(status = {}) {
  $('#pipeline').innerHTML = PIPE.map(([k, label]) => `<li class="${status[k] || ''}">${label}${status[k + 'Msg'] ? ' — ' + status[k + 'Msg'] : ''}</li>`).join('');
}
$('#detect').onclick = async () => {
  const i = state.current, frame = state.frames[i], clip = state.audioClips[i];
  const st = {}; const btn = $('#detect'); btn.disabled = true;
  delete state.detections[i]; state.chosenBox = null; renderAnnotate();
  try {
    st.extract = 'run'; renderPipeline(st);
    const ext = await api('/api/extract', { frame: frame.dataUrl });
    st.extract = 'ok'; st.extractMsg = `${ext.candidate_boxes.length} objects`;
    const spectrogram = spectrogramImage(clip);
    const frameMarked = markedFrame(frame, ext.candidate_boxes);
    st.assign = 'run'; renderPipeline(st);
    const asg = await api('/api/assign', { frameMarked, spectrogram, audioFeatures: clip.features, ...ext });
    st.assign = 'ok'; renderPipeline(st);
    st.evaluate = 'run'; renderPipeline(st);
    const ev = await api('/api/evaluate', { frameMarked, spectrogram, audioFeatures: clip.features, ...ext, ...asg });
    st.evaluate = 'ok'; st.evaluateMsg = `calibration v${ev.parameters_version}`; renderPipeline(st);
    state.detections[i] = {
      candidate_boxes: ext.candidate_boxes, object_types: ext.object_types, sound_predictions: asg.sound_predictions,
      sound_scores: ev.sound_scores,
      candidates: ext.candidate_boxes.map((b, k) => ({
        id: b.id, box: { x: b.x, y: b.y, w: b.w, h: b.h }, object_type: ext.object_types[k], sound: asg.sound_predictions[k],
        raw_score: ev.candidates[k].raw_score, score: ev.candidates[k].score, features: ev.candidates[k].features,
      })),
    };
  } catch (err) {
    for (const [k] of PIPE) if (st[k] === 'run') { st[k] = 'err'; st[k + 'Msg'] = err.message; }
    renderPipeline(st);
  } finally { btn.disabled = false; btn.textContent = 'Regenerate'; }
  if (state.current === i) renderAnnotate();
};
$('#threshold').oninput = () => { $('#threshold-val').textContent = Number($('#threshold').value).toFixed(2); renderAnnotate(); };

function soundingBoxes() {
  const d = state.detections[state.current];
  return d ? selectSoundingBoxes(d.candidates, Number($('#threshold').value)) : [];
}

// ---------------- Process 1: human select + human compose + tool compose ----------------
$('#frame-canvas').addEventListener('click', (e) => {
  if (state.drawing || state.step) return;
  const p = canvasPoint($('#frame-canvas'), e);
  const hits = soundingBoxes().filter((c) => p.x >= c.box.x && p.x <= c.box.x + c.box.w && p.y >= c.box.y && p.y <= c.box.y + c.box.h);
  if (hits.length) { hits.sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h); chooseBox(hits[0].id); }
});
function chooseBox(id) {
  const c = state.detections[state.current].candidates.find((x) => x.id === id);
  state.chosenBox = id; state.chosenSound = c.sound;
  renderAnnotate();
}
$('#chosen-sound').onchange = (e) => { state.chosenSound = e.target.value; };
$('#save-keyframe').onclick = () => {
  const d = state.detections[state.current];
  const c = d.candidates.find((x) => x.id === state.chosenBox);
  const frame = state.frames[state.current];
  const ann = composeFrameAnnotation({ // human compose -> frame_annotation_1
    frame: frame.index, time: frame.time, box: c.box, sound: state.chosenSound, object_type: c.object_type,
    source: 'model', candidates: d.candidates,
  });
  commitKeyframe(ann);
};

// ---------------- Process 2: human specify + human select + human compose ----------------
fillSoundSelect($('#manual-sound'), SOUND_CLASSES, 'speech');
let cancelDraw = null;
function stopDrawing() { if (cancelDraw) cancelDraw(); cancelDraw = null; state.drawing = false; $('#frame-canvas').classList.remove('drawing'); }
$('#draw-box').onclick = () => {
  if (!state.frames.length) return;
  stopDrawing(); state.drawing = true; $('#frame-canvas').classList.add('drawing');
  setStatus('Drag on the frame to draw the sounding object\'s box.');
  cancelDraw = enableBoxDrawing($('#frame-canvas'),
    (b) => drawFrame($('#frame-canvas'), state.frames[state.current], [{ box: b, color: '#f59e0b', dashed: true }]),
    (b) => { state.manualBox = b; stopDrawing(); renderAnnotate(); setStatus('Box drawn. Save the manual annotation.'); });
};
$('#manual-sound').onchange = () => renderAnnotate();
$('#save-manual').onclick = () => {
  const frame = state.frames[state.current];
  const sound = $('#manual-sound').value;
  const d = state.detections[state.current];
  const ann = composeFrameAnnotation({
    frame: frame.index, time: frame.time, box: state.manualBox, sound, object_type: null, source: 'manual',
    candidates: d?.candidates, // keeps negatives for training model_3
  });
  commitKeyframe(ann);
};

/** tool compose -> keyframe_annotations_1*, then Process 3 runs. */
function commitKeyframe(ann) {
  state.keyframes = addKeyframeAnnotation(state.keyframes, ann);
  state.chosenBox = null; state.manualBox = null;
  runPropagation();
  save();
  renderAll();
}

// ---------------- Process 3: expand -> evaluate -> select -> expand ----------------
function runPropagation() {
  if (!state.keyframes.length) { state.propagation = null; return; }
  const predicted = predictKeyframes(state.keyframes);                                 // tool expand
  const evaluation = evaluateConsistency(state.keyframes, predicted);                  // tool evaluate
  const nextKeyframe = selectNextKeyframe(state.keyframes, state.frames.length, evaluation); // tool select
  const expanded = expandKeyframes(state.keyframes, state.frames, state.audioClips.map((c) => c.features), state.frameAnnotations); // tool expand
  pushFrameAnnotations(expanded);
  state.propagation = { predicted, evaluation, nextKeyframe };
}
function pushFrameAnnotations(next) {
  state.history.push(state.frameAnnotations); if (state.history.length > 50) state.history.shift();
  state.frameAnnotations = next; state.faVersion++;
}
function renderPropagation() {
  const p = state.propagation;
  if (!p) { $('#consistency').innerHTML = '<p class="muted">Save a keyframe annotation to propagate it to all frames.</p>'; $('#next-kf').innerHTML = ''; return; }
  const ev = p.evaluation;
  $('#consistency').innerHTML =
    `<p>Annotation consistency: <span class="${ev.consistency === 'consistent' ? 'ok-badge' : 'bad-badge'}">${ev.consistency}</span>
     <span class="muted">(${state.keyframes.length} keyframes, ${p.predicted.length} cross-checked)</span></p>` +
    (ev.issues.length ? `<table><tr><th>frame</th><th>predicted</th><th>annotated</th><th>IoU</th></tr>${ev.issues.map((i) =>
      `<tr><td><a href="#" data-go="${i.frame}">#${i.frame}</a></td><td>${fmtSound(i.expected_sound)}</td><td>${fmtSound(i.actual_sound)}</td><td>${i.iou}</td></tr>`).join('')}</table>` : '');
  $('#next-kf').innerHTML = p.nextKeyframe == null ? '<p>Every frame is covered.</p>' :
    `<p>Suggested next keyframe: <strong>#${p.nextKeyframe}</strong> (${state.frames[p.nextKeyframe].time.toFixed(2)} s)
     <button class="btn small" data-go="${p.nextKeyframe}">Go</button></p>`;
  document.querySelectorAll('[data-go]').forEach((el) => (el.onclick = (e) => { e.preventDefault(); selectFrame(Number(el.dataset.go)); }));
}

// ---------------- Process 4: tool expand (track) -> human evaluate -> tool compose ----------------
function currentFrameAnnotation() {
  return state.frameAnnotations[state.current] || state.keyframes.find((k) => k.frame === state.current) || null;
}
function proposeNext() {
  const from = currentFrameAnnotation();
  const i = state.current;
  if (!from || i + 1 >= state.frames.length) { state.step = null; renderAnnotate(); setStatus(from ? 'Reached the last frame.' : 'This frame has no annotation to track.'); return; }
  const a = state.frames[i], b = state.frames[i + 1];
  const proposal = trackToNextFrame(from, a.gray, b.gray, a.gw, a.gh, b.index, b.time, state.audioClips[i + 1]?.features);
  state.current = i + 1; state.step = { proposal };
  renderAnnotate(); renderTimeline();
}
$('#step-start').onclick = proposeNext;
$('#step-confirm').onclick = () => {
  const ann = { ...state.step.proposal, source: 'confirmed' };       // confirmation_1 = confirmed
  pushFrameAnnotations(setFrameAnnotation(state.frameAnnotations, ann)); // tool compose
  save();
  proposeNext();
};
$('#step-reject').onclick = () => {                                    // confirmation_1 = rejected
  const f = state.step.proposal.frame;
  state.step = null;
  setStatus(`Proposal for frame #${f} rejected — annotate it as a keyframe (sections 1–2) or edit it in the grid.`);
  renderAnnotate();
};
$('#step-stop').onclick = () => { state.step = null; renderAnnotate(); };

// ---------------- Annotate tab rendering ----------------
function renderAnnotate() {
  if (!state.frames.length) return;
  const i = state.current, frame = state.frames[i], clip = state.audioClips[i];
  const kf = state.keyframes.find((k) => k.frame === i);
  const fa = state.frameAnnotations[i];
  $('#frame-label').textContent = `Frame #${i} · ${frame.time.toFixed(2)} s`;
  $('#frame-badge').textContent = kf ? `keyframe: ${fmtSound(kf.sound)}` : fa ? `${fa.source}: ${fmtSound(fa.sound)}` : 'not annotated';
  $('#spec').src = spectrogramImage(clip);
  const f = clip.features;
  $('#audio-feats').innerHTML = [['loudness', `${f.loudness_db} dB${f.silent ? ' (silent)' : ''}`], ['centroid', `${f.spectral_centroid_hz} Hz`],
    ['low / mid / high', `${f.band_low_lt300hz} / ${f.band_mid_300_3000hz} / ${f.band_high_gt3000hz}`], ['zero-crossing', f.zero_crossing_rate]]
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

  const overlays = [];
  const d = state.detections[i];
  const sounding = soundingBoxes();
  if (state.step) {
    const p = state.step.proposal;
    overlays.push({ box: p.box, color: '#f59e0b', dashed: true, label: `proposed: ${fmtSound(p.sound)}` });
  } else {
    if (fa && !kf) overlays.push({ box: fa.box, color: '#93c5fd', dashed: true, label: fmtSound(fa.sound) });
    if (kf) overlays.push({ box: kf.box, color: '#2563eb', label: 'keyframe: ' + fmtSound(kf.sound), width: 4 });
    sounding.forEach((c) => overlays.push({ box: c.box, color: c.id === state.chosenBox ? '#16a34a' : COLORS[(c.id - 1) % COLORS.length],
      label: `#${c.id} ${fmtSound(c.sound)} ${c.score.toFixed(2)}`, width: c.id === state.chosenBox ? 5 : 2 }));
    if (state.manualBox) overlays.push({ box: state.manualBox, color: '#f59e0b', label: 'manual: ' + fmtSound($('#manual-sound').value), width: 4 });
  }
  drawFrame($('#frame-canvas'), frame, overlays);

  // sounding_boxes list
  $('#detect').textContent = d ? 'Regenerate' : 'Detect sound sources';
  if (!d) { $('#sounding-list').innerHTML = ''; renderPipeline(); }
  else if (!sounding.length) $('#sounding-list').innerHTML = '<p class="muted">No candidate passes the threshold. Lower it or annotate manually.</p>';
  else $('#sounding-list').innerHTML = sounding.map((c) =>
    `<div class="cand ${c.id === state.chosenBox ? 'sel' : ''}" data-id="${c.id}"><span class="num" style="background:${COLORS[(c.id - 1) % COLORS.length]}">${c.id}</span>
      <span style="flex:1">${fmtSound(c.sound)}</span><span class="bar"><i style="width:${c.score * 100}%"></i></span><span>${c.score.toFixed(2)}</span></div>`).join('');
  document.querySelectorAll('.cand').forEach((el) => (el.onclick = () => chooseBox(Number(el.dataset.id))));
  $('#choose').classList.toggle('hidden', state.chosenBox == null);
  if (state.chosenBox != null) {
    const preds = [...new Set(d.sound_predictions)]; // chosen_sound_1 comes from sound_predictions_1*
    fillSoundSelect($('#chosen-sound'), preds, state.chosenSound);
  }
  $('#cand-table').innerHTML = d ? '<tr><th>#</th><th>object</th><th>sound</th><th>raw</th><th>score</th></tr>' + d.candidates.map((c) =>
    `<tr><td>${c.id}</td><td>${c.object_type}</td><td>${fmtSound(c.sound)}</td><td>${c.raw_score.toFixed(2)}</td><td>${c.score.toFixed(2)}</td></tr>`).join('') : '';

  const manualNone = $('#manual-sound').value === 'none';
  $('#save-manual').disabled = !(state.manualBox || manualNone);
  $('#step-start').disabled = !currentFrameAnnotation() || !!state.step;
  $('#step-review').classList.toggle('hidden', !state.step);
  if (state.step) {
    const p = state.step.proposal;
    $('#step-info').innerHTML = `Frame #${p.frame}: <strong>${fmtSound(p.sound)}</strong>${p.box ? '' : ' (no box — clip is silent)'}${p.match_cost != null ? ` <span class="muted">match cost ${p.match_cost}</span>` : ''}`;
  }
  renderPropagation();
}

// ---------------- Timeline (all tabs) ----------------
function renderTimeline() {
  const c = $('#timeline'), n = state.frames.length;
  c.width = c.clientWidth * devicePixelRatio; c.height = 34 * devicePixelRatio;
  const ctx = c.getContext('2d'); ctx.scale(devicePixelRatio, devicePixelRatio);
  const W = c.clientWidth; ctx.clearRect(0, 0, W, 34);
  if (!n) return;
  const cw = W / n;
  const kfs = new Set(state.keyframes.map((k) => k.frame));
  for (let i = 0; i < n; i++) {
    const a = state.frameAnnotations[i];
    ctx.fillStyle = kfs.has(i) ? '#2563eb' : !a ? '#f1f3f5' : a.sound === 'none' ? '#d1d5db' : a.source === 'confirmed' || a.source === 'edited' ? '#16a34a' : '#93c5fd';
    ctx.fillRect(i * cw + 0.5, 8, Math.max(1, cw - 1), 18);
  }
  const nk = state.propagation?.nextKeyframe;
  if (nk != null) { ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.moveTo(nk * cw + cw / 2, 8); ctx.lineTo(nk * cw + cw / 2 - 6, 0); ctx.lineTo(nk * cw + cw / 2 + 6, 0); ctx.fill(); }
  const cur = activeTab === 'annotate' ? state.current : state.selectedFrame;
  if (cur != null) { ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.strokeRect(cur * cw + 0.5, 6, Math.max(2, cw - 1), 22); }
}
$('#timeline').addEventListener('click', (e) => {
  if (!state.frames.length) return;
  const i = Math.floor(canvasPoint($('#timeline'), e).x * state.frames.length);
  if (activeTab === 'annotate') selectFrame(i);
  else if (activeTab === 'grid') selectGridFrame(i);
  else if (activeTab === 'player') { $('#player-video').pause(); $('#player-video').currentTime = state.frames[i].time; selectPlayerFrame(i); }
});

// ---------------- Shared editor (human modify, processes 5 & 6) ----------------
function mountEditor(container, frameIndex) {
  const frame = state.frames[frameIndex];
  const cur = state.frameAnnotations[frameIndex];
  let box = cur?.box || null, sound = cur?.sound || 'speech';
  container.innerHTML = `<div class="editor"><h3>Frame #${frameIndex} · ${frame.time.toFixed(2)} s</h3>
    <p class="muted">${cur ? `${cur.source} annotation` : 'Not annotated'} · frame_annotations v${state.faVersion}</p>
    <canvas></canvas><p class="muted">Drag on the image to redraw the box.</p>
    <label class="row">Sound <select></select></label>
    <button class="btn primary" data-a="apply">Apply edit</button>
    <button class="btn" data-a="none">Mark as no sound</button>
    <button class="btn" data-a="undo" ${state.history.length ? '' : 'disabled'}>Undo</button>
    <p class="muted" data-a="msg"></p></div>`;
  const canvas = container.querySelector('canvas'), sel = container.querySelector('select');
  fillSoundSelect(sel, SOUND_CLASSES, sound);
  const redraw = (b = box) => drawFrame(canvas, frame, b ? [{ box: b, color: '#16a34a', label: fmtSound(sel.value), width: 4 }] : []);
  redraw();
  sel.onchange = () => redraw();
  enableBoxDrawing(canvas, (b) => redraw(b), (b) => { box = b; redraw(); });
  const msg = container.querySelector('[data-a=msg]');
  container.querySelector('[data-a=apply]').onclick = () => {
    try {
      const ann = composeFrameAnnotation({ frame: frameIndex, time: frame.time, box, sound: sel.value, object_type: cur?.object_type ?? null, source: 'edited' });
      pushFrameAnnotations(setFrameAnnotation(state.frameAnnotations, ann)); save(); renderAll(); mountEditor(container, frameIndex);
    } catch (e) { msg.textContent = e.message; }
  };
  container.querySelector('[data-a=none]').onclick = () => {
    const ann = composeFrameAnnotation({ frame: frameIndex, time: frame.time, box: null, sound: 'none', source: 'edited' });
    pushFrameAnnotations(setFrameAnnotation(state.frameAnnotations, ann)); save(); renderAll(); mountEditor(container, frameIndex);
  };
  container.querySelector('[data-a=undo]').onclick = () => {
    state.frameAnnotations = state.history.pop(); state.faVersion++; save(); renderAll(); mountEditor(container, frameIndex);
  };
}

// ---------------- Process 5: tool translate (thumbnail grid) -> human select -> human modify ----------------
function renderGrid() {
  const g = $('#grid');
  g.innerHTML = state.frames.map((f) => {
    const a = state.frameAnnotations[f.index];
    const ov = a?.box ? `<div class="ov" style="left:${a.box.x * 100}%;top:${a.box.y * 100}%;width:${a.box.w * 100}%;height:${a.box.h * 100}%;border-color:${a.source === 'edited' || a.source === 'confirmed' ? '#16a34a' : state.keyframes.some((k) => k.frame === f.index) ? '#2563eb' : '#93c5fd'}"></div>` : '';
    return `<div class="thumb ${state.selectedFrame === f.index ? 'sel' : ''}" data-i="${f.index}"><img src="${f.dataUrl}" loading="lazy" />${ov}
      <div class="cap"><span>#${f.index}</span><span>${a ? fmtSound(a.sound) : '–'}</span></div></div>`;
  }).join('');
  g.querySelectorAll('.thumb').forEach((el) => (el.onclick = () => selectGridFrame(Number(el.dataset.i))));
}
function selectGridFrame(i) {
  state.selectedFrame = i; // selected_frame_1
  renderGrid(); renderTimeline(); mountEditor($('#grid-editor'), i);
  document.querySelector(`.thumb[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' });
}

// ---------------- Process 6: tool compose (annotated video) -> human select -> human modify ----------------
const pv = $('#player-video'), po = $('#player-overlay');
function frameAtTime(t) {
  if (!state.frames.length) return null;
  return Math.max(0, Math.min(state.frames.length - 1, Math.floor(t * state.fps)));
}
function drawOverlay() {
  po.width = pv.clientWidth; po.height = pv.clientHeight;
  po.style.width = pv.clientWidth + 'px'; po.style.height = pv.clientHeight + 'px';
  const ctx = po.getContext('2d'); ctx.clearRect(0, 0, po.width, po.height);
  const i = frameAtTime(pv.currentTime);
  if (i == null || !pv.videoWidth) return;
  // letterbox-aware content rect
  const ar = pv.videoWidth / pv.videoHeight, W = po.width, H = po.height;
  let cw = W, ch = W / ar; if (ch > H) { ch = H; cw = H * ar; }
  ctx.save(); ctx.translate((W - cw) / 2, (H - ch) / 2);
  const a = state.frameAnnotations[i];
  if (a?.box) drawBox(ctx, cw, ch, { box: a.box, color: '#22c55e', label: `${fmtSound(a.sound)} · #${i}` });
  else if (a) { ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(8, 8, 150, 24); ctx.fillStyle = '#fff'; ctx.font = '14px system-ui'; ctx.fillText(`#${i} no sounding object`, 14, 25); }
  ctx.restore();
}
(function loop() { if (activeTab === 'player') drawOverlay(); requestAnimationFrame(loop); })();
pv.addEventListener('pause', () => { const i = frameAtTime(pv.currentTime); if (i != null) selectPlayerFrame(i); });
pv.addEventListener('play', () => { $('#player-editor').innerHTML = '<p class="muted">Pause the video to edit the current frame.</p>'; });
function selectPlayerFrame(i) {
  state.selectedFrame = i; // selected_frame_2
  renderTimeline(); mountEditor($('#player-editor'), i);
}

// ---------------- Process 7: model_3 train ----------------
async function renderParams() {
  state.params = await api('/api/grounding-parameters');
  const p = state.params;
  const nCand = state.keyframes.reduce((s, k) => s + (k.candidates?.length || 0), 0);
  $('#params').innerHTML = `<table><tr><th>feature</th><th>weight</th></tr>${p.features.map((f, i) => `<tr><td>${f}</td><td>${p.weights[i]}</td></tr>`).join('')}
    <tr><td>bias</td><td>${p.bias}</td></tr></table>
    <p>Version ${p.version} · trained on ${p.trained_on} candidates (${p.positives} positive)${p.accuracy != null ? ` · training accuracy ${(p.accuracy * 100).toFixed(1)}%` : ''}${p.trained_at ? ` · ${new Date(p.trained_at).toLocaleString()}` : ''}</p>
    <p class="muted">Available now: ${state.keyframes.length} keyframe annotations with ${nCand} scored candidates.</p>`;
}
$('#train').onclick = async () => {
  $('#train-status').textContent = 'Training…';
  try {
    const p = await api('/api/train', { keyframe_annotations: state.keyframes });
    $('#train-status').textContent = `Trained version ${p.version}. New detections use the updated calibration.`;
  } catch (e) { $('#train-status').textContent = 'Error: ' + e.message; }
  renderParams();
};
$('#reset-params').onclick = async () => { await api('/api/grounding-parameters/reset', {}); $('#train-status').textContent = 'Reset.'; renderParams(); };

// ---------------- tabs, persistence, export ----------------
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => {
  activeTab = b.dataset.tab;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + activeTab));
  if (activeTab !== 'player') pv.pause();
  renderAll();
}));
function renderAll() {
  renderTimeline();
  if (activeTab === 'annotate') renderAnnotate();
  if (activeTab === 'grid') renderGrid();
  if (activeTab === 'model') renderParams();
}
window.addEventListener('resize', renderTimeline);

function projectJSON() {
  return {
    video: state.videoFile?.name, fps: state.fps, frame_count: state.frames.length,
    keyframe_annotations: state.keyframes, frame_annotations: state.frameAnnotations, frame_annotations_version: state.faVersion,
    detections: state.detections,
  };
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  $('#saved').textContent = 'Saving…';
  saveTimer = setTimeout(async () => {
    try {
      await fetch('/api/projects/' + encodeURIComponent(state.projectKey), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(projectJSON()) });
      $('#saved').textContent = 'Saved';
    } catch { $('#saved').textContent = 'Save failed'; }
  }, 400);
}
async function loadProject() {
  const p = await api('/api/projects/' + encodeURIComponent(state.projectKey));
  if (!p || p.frame_count !== state.frames.length) return;
  state.keyframes = p.keyframe_annotations || [];
  state.frameAnnotations = p.frame_annotations || state.frameAnnotations;
  state.faVersion = p.frame_annotations_version || 1;
  state.detections = p.detections || {};
  if (state.keyframes.length) {
    const predicted = predictKeyframes(state.keyframes), evaluation = evaluateConsistency(state.keyframes, predicted);
    state.propagation = { predicted, evaluation, nextKeyframe: selectNextKeyframe(state.keyframes, state.frames.length, evaluation) };
  }
  $('#saved').textContent = 'Restored saved annotations';
}
$('#export').onclick = () => {
  const blob = new Blob([JSON.stringify(projectJSON(), null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: (state.videoFile?.name || 'video') + '.annotations.json' });
  a.click();
};
renderPipeline();
renderPropagation();
