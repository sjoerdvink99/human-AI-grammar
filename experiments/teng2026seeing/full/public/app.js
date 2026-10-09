// Process 1 — Continuous situated assistance (browser side).
import { detectAttentionEvent, objectAt, EMBEDDING_DIMS } from '/shared/tools.js';
import { drawOverlay, speak } from './ar.js';

const $ = (id) => document.getElementById(id);
const els = {
  video: $('video'), still: $('still'), overlay: $('overlay'), stage: $('stage'), gazeDot: $('gazeDot'),
  hint: $('stageHint'), status: $('status'), pipeline: $('pipeline'), cards: $('cards'), transcript: $('transcript'),
  reaction: $('reaction'), reactionTimer: $('reactionTimer'), micLevel: $('micLevel'), historyList: $('historyList'),
};

const SEGMENT_INTERVAL_MS = 10000;
const REACTION_WINDOW_MS = 10000;
const GAZE_WINDOW_MS = 4000;

// ---- Representations held in the browser (named after the design identifiers) ----
let videoStream = null;          // video_stream_1 (MediaStream) — or a still image source
let audioStream = null;          // audio_stream_1 (MediaStream)
let gazePoints = [];             // gaze_points_1*  {x,y,t,down}
let objectDetections = [];       // object_detections_1*
let userInstruction = null;      // user_instruction_1 {text,t}
let objectCards = [];            // object_cards_1* (server is the source of truth)
let arFeedback = null;           // ar_feedback_1 (what is drawn)
let lastGaze = null;

let phase = 'idle';              // idle | perceiving | cycle | reaction | reflecting | complete
let pointer = null, pointerDown = false;
let lastFired = {};
let segmenting = false, lastSegmentAt = 0;
let reaction = null;             // user_reaction_1 being collected
let cycleNo = 0;
const muted = () => $('muteToggle').checked;

// ---------------- session ----------------
$('startBtn').onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
    videoStream = new MediaStream(s.getVideoTracks());
    audioStream = new MediaStream(s.getAudioTracks());
    els.video.srcObject = videoStream;
    els.video.hidden = false; els.still.hidden = true;
    await els.video.play();
    fitStage(els.video.videoWidth, els.video.videoHeight);
    startMicMeter(audioStream);
  } catch (e) {
    alert('Camera/microphone unavailable: ' + e.message + '\nYou can use “Use image” instead.');
    return;
  }
  beginPerceiving();
};

$('imageInput').onchange = (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  els.still.onload = () => {
    videoStream = 'still';
    els.still.hidden = false; els.video.hidden = true;
    fitStage(els.still.naturalWidth, els.still.naturalHeight);
    beginPerceiving();
  };
  els.still.src = url;
};

function beginPerceiving() {
  els.hint.hidden = true;
  $('rescanBtn').disabled = false; $('completeBtn').disabled = false;
  $('startBtn').disabled = true;
  objectDetections = []; lastSegmentAt = 0;
  setPhase('perceiving');
  startSpeechToText();
}

$('completeBtn').onclick = () => {
  setPhase('complete');
  arFeedback = null;
  window.speechSynthesis?.cancel();
  if (reaction) finishReaction();
  addHistory({ title: 'Task complete', body: 'Session ended by the user.' });
};
$('rescanBtn').onclick = () => segment(true);
$('resetMem').onclick = async () => {
  if (!confirm('Delete all object memory cards?')) return;
  objectCards = await (await fetch('/api/cards/reset', { method: 'POST' })).json();
  renderCards();
};

function fitStage(w, h) {
  els.stage.style.aspectRatio = `${w} / ${h}`;
  requestAnimationFrame(resizeCanvas);
}
function resizeCanvas() {
  const r = els.stage.getBoundingClientRect();
  els.overlay.width = r.width; els.overlay.height = r.height;
}
window.addEventListener('resize', resizeCanvas);

function setPhase(p) {
  phase = p;
  const labels = { idle: 'idle', perceiving: 'watching', cycle: 'thinking…', reaction: 'awaiting your reaction', reflecting: 'updating memory…', complete: 'task complete' };
  els.status.textContent = labels[p];
  els.status.dataset.phase = p;
}

// ---------------- frames ----------------
function sourceEl() { return videoStream === 'still' ? els.still : els.video; }
function captureFrame(maxW = 960) {
  const src = sourceEl();
  const sw = src.videoWidth || src.naturalWidth, sh = src.videoHeight || src.naturalHeight;
  const scale = Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}
const toJpeg = (c, q = 0.8) => c.toDataURL('image/jpeg', q);
function cropBox(frame, [x, y, w, h], pad = 0.03) {
  const X = Math.max(0, x - pad), Y = Math.max(0, y - pad);
  const W = Math.min(1 - X, w + 2 * pad), H = Math.min(1 - Y, h + 2 * pad);
  const c = document.createElement('canvas');
  const scale = Math.min(1, 256 / (W * frame.width));
  c.width = Math.max(8, Math.round(W * frame.width * scale)); c.height = Math.max(8, Math.round(H * frame.height * scale));
  c.getContext('2d').drawImage(frame, X * frame.width, Y * frame.height, W * frame.width, H * frame.height, 0, 0, c.width, c.height);
  return toJpeg(c, 0.85);
}

// ---------------- [model_1 extract] ----------------
async function segment(force = false) {
  if (segmenting || phase === 'idle' || phase === 'complete') return;
  if (!force && (phase === 'cycle' || phase === 'reaction' || phase === 'reflecting')) return;
  segmenting = true; lastSegmentAt = Date.now();
  $('rescanBtn').textContent = 'Scanning…';
  try {
    const r = await fetch('/api/segment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frame: toJpeg(captureFrame()) }) });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    objectDetections = j.object_detections;
  } catch (e) {
    console.warn('segmentation failed', e);
  } finally {
    segmenting = false; lastSegmentAt = Date.now();
    $('rescanBtn').textContent = 'Rescan objects';
  }
}

// ---------------- gaze (pointer proxy) ----------------
function normPoint(ev) {
  const r = els.stage.getBoundingClientRect();
  return { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height };
}
els.stage.addEventListener('pointermove', (ev) => { pointer = normPoint(ev); });
els.stage.addEventListener('pointerleave', () => { pointer = null; pointerDown = false; });
els.stage.addEventListener('pointerdown', (ev) => { pointer = normPoint(ev); pointerDown = true; els.stage.setPointerCapture(ev.pointerId); });
els.stage.addEventListener('pointerup', () => { pointerDown = false; });

setInterval(() => {   // 30 Hz gaze sampling + tool_2 event detection
  const now = Date.now();
  if (pointer) gazePoints.push({ x: pointer.x, y: pointer.y, t: now, down: pointerDown });
  gazePoints = gazePoints.filter((g) => now - g.t < GAZE_WINDOW_MS);
  lastGaze = pointer;
  els.gazeDot.hidden = !pointer;
  if (pointer) {
    els.gazeDot.style.left = pointer.x * 100 + '%'; els.gazeDot.style.top = pointer.y * 100 + '%';
    els.gazeDot.classList.toggle('down', pointerDown);
  }
  if (reaction && pointer) trackReactionGaze(now);

  if (phase === 'perceiving') {
    if (!segmenting && now - lastSegmentAt > SEGMENT_INTERVAL_MS) segment();
    // [tool_2 select]
    const ev = detectAttentionEvent({ gazePoints, detections: objectDetections, userInstruction, lastFired, now });
    if (ev) {
      lastFired[`${ev.type}:${ev.object_id}`] = now;
      if (ev.type === 'speech') lastFired.__speech = userInstruction.t;
      runCycle(ev);
    }
  }
}, 33);

(function loop() {
  drawOverlay(els.overlay, { detections: objectDetections, showDetections: $('detToggle').checked, ar: arFeedback, gaze: lastGaze });
  requestAnimationFrame(loop);
})();

// ---------------- [tool_1 translate] speech to text ----------------
let recognition = null;
function startSpeechToText() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || recognition) { if (!SR) els.transcript.innerHTML = '<span class="muted">Speech recognition is not supported in this browser — type below.</span>'; return; }
  recognition = new SR();
  recognition.continuous = true; recognition.interimResults = true; recognition.lang = navigator.language || 'en-US';
  recognition.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) onUtterance(r[0].transcript.trim()); else interim += r[0].transcript;
    }
    if (interim) els.transcript.innerHTML = `<span class="muted">${esc(interim)}</span>`;
  };
  recognition.onend = () => { if (phase !== 'complete' && phase !== 'idle') try { recognition.start(); } catch {} };
  try { recognition.start(); } catch {}
}
function onUtterance(text) {
  if (!text) return;
  userInstruction = { text, t: Date.now() };
  els.transcript.innerHTML = `“${esc(text)}”`;
  if (reaction) { reaction.utterances.push({ text, t_ms: Date.now() - reaction.start }); scheduleReactionEnd(2500); }
}
$('sayForm').onsubmit = (e) => { e.preventDefault(); const v = $('sayInput').value.trim(); if (v) onUtterance(v); $('sayInput').value = ''; };

function startMicMeter(stream) {
  try {
    const ac = new AudioContext();
    const an = ac.createAnalyser(); an.fftSize = 512;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    (function tick() {
      an.getByteTimeDomainData(buf);
      let s = 0; for (const v of buf) s += ((v - 128) / 128) ** 2;
      els.micLevel.style.width = Math.min(100, Math.sqrt(s / buf.length) * 400) + '%';
      requestAnimationFrame(tick);
    })();
  } catch {}
}

// ---------------- model_2 extract … model_4 translate, then tool_4 ----------------
async function runCycle(attentionEvent) {
  setPhase('cycle');
  cycleNo++;
  $('cycleCount').textContent = `#${cycleNo}`;
  archivePipeline();
  const frame = captureFrame();
  const crop = cropBox(frame, attentionEvent.bbox);
  const target = objectDetections.find((d) => d.id === attentionEvent.object_id);
  const instr = userInstruction && Date.now() - userInstruction.t < 15000 ? userInstruction.text : null;

  pipe('tool_2 select', 'attention_event', renderEvent(attentionEvent, crop), 'done');
  pipe('tool_1 translate', 'user_instruction', instr ? `“${esc(instr)}”` : '<span class="muted">(no recent speech)</span>', 'done');

  const c = { attentionEvent, target, crop };
  let pending = null;
  try {
    const res = await fetch('/api/cycle', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ frame: toJpeg(frame), crop, object_detections: objectDetections, user_instruction: instr, attention_event: attentionEvent }),
    });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const msg = JSON.parse(buf.slice(0, nl)); buf = buf.slice(nl + 1);
        if (msg.step === 'start') pending = pipe(msg.data, '', '<span class="spinner"></span>', 'running');
        else if (msg.step === 'error') throw new Error(msg.data);
        else if (msg.step === 'cycle' || msg.step === 'done') c.id = msg.data.id;
        else {
          c[msg.step] = msg.data;
          const html = renderRep(msg.step, msg.data);
          if (msg.step === 'memory_match') pipe('tool_3 match', 'memory_match', html, 'done');
          else if (pending) { fillPipe(pending, msg.step, html); pending = null; }
        }
      }
    }
  } catch (e) {
    if (pending) fillPipe(pending, 'error', esc(e.message), 'error');
    else pipe('error', '', esc(e.message), 'error');
    if (phase !== 'complete') setPhase('perceiving');
    return;
  }

  if (phase === 'complete') return;   // task ended while the cycle was running
  // [tool_4 translate] — AR display and speech playback
  const s = c.feedback_strategy;
  if (s.intervene && c.feedback_text) {
    const drawVisual = s.modality === 'visual' || s.modality === 'both';
    arFeedback = {
      visible: drawVisual,
      target: target || { bbox: attentionEvent.bbox, label: attentionEvent.label },
      caption: c.feedback_text.caption, text: c.feedback_text.text, checklist: c.feedback_text.checklist,
      form: s.form, urgency: s.urgency, modality: s.modality,
    };
    pipe('tool_4 translate', 'ar_feedback', drawVisual ? `Drawn in view: <b>${esc(s.form)}</b> on ${esc(arFeedback.target.label)}` : 'Nothing drawn (speech only)', 'done');
    speak(c.speech_feedback, { muted: muted() });
  } else {
    arFeedback = null;
    pipe('tool_4 translate', 'ar_feedback', '<span class="muted">No guidance shown — the assistant chose not to intervene.</span>', 'done');
  }
  startReaction(c);
}

// ---------------- [human act] — the reaction window ----------------
function startReaction(c) {
  setPhase('reaction');
  reaction = { cycle: c, start: Date.now(), utterances: [], dwell: {}, holds: {}, explicit: 'none', correction_text: '' };
  els.reaction.hidden = false;
  scheduleReactionEnd(REACTION_WINDOW_MS);
  const tick = () => {
    if (!reaction) return;
    els.reactionTimer.textContent = Math.max(0, Math.ceil((reaction.deadline - Date.now()) / 1000)) + ' s';
    requestAnimationFrame(tick);
  };
  tick();
}
function scheduleReactionEnd(ms) {
  if (!reaction) return;
  const deadline = Date.now() + ms;
  if (reaction.deadline && reaction.deadline < deadline && ms !== REACTION_WINDOW_MS) return;
  reaction.deadline = deadline;
  clearTimeout(reaction.timer);
  reaction.timer = setTimeout(finishReaction, ms);
}
function trackReactionGaze(now) {
  const d = objectAt(pointer, objectDetections);
  if (!d) return;
  reaction.dwell[d.label] = (reaction.dwell[d.label] || 0) + 33;
  if (pointerDown) reaction.holds[d.label] = (reaction.holds[d.label] || 0) + 33;
}
document.querySelectorAll('[data-explicit]').forEach((b) => (b.onclick = () => {
  if (!reaction) return;
  reaction.explicit = b.dataset.explicit;
  document.querySelectorAll('[data-explicit]').forEach((x) => x.classList.toggle('on', x === b));
  scheduleReactionEnd(1500);
}));
$('correctForm').onsubmit = (e) => {
  e.preventDefault();
  if (!reaction) return;
  reaction.correction_text = $('correctInput').value.trim();
  reaction.explicit = 'correction';
  $('correctInput').value = '';
  finishReaction();
};
$('reactionDone').onclick = () => finishReaction();

async function finishReaction() {
  if (!reaction) return;
  const r = reaction; reaction = null;
  clearTimeout(r.timer);
  els.reaction.hidden = true;
  document.querySelectorAll('[data-explicit]').forEach((x) => x.classList.remove('on'));
  const user_reaction = {
    frame: toJpeg(captureFrame(640), 0.7),
    utterances: r.utterances,
    looked_at: Object.entries(r.dwell).filter(([, ms]) => ms >= 500).map(([label, ms]) => ({ label, ms })),
    handled: Object.entries(r.holds).filter(([, ms]) => ms >= 300).map(([label, ms]) => ({ label, ms })),
    explicit: r.explicit, correction_text: r.correction_text, window_ms: Date.now() - r.start,
  };
  pipe('human act', 'user_reaction', renderReaction(user_reaction), 'done');
  const ended = phase === 'complete';
  if (!ended) setPhase('reflecting');

  // [model_2 evaluate]~ → [model_2 modify]~
  const ev = pipe('model_2 evaluate', '', '<span class="spinner"></span>', 'running');
  const ar_feedback = arFeedback ? { drawn: arFeedback.visible, form: arFeedback.form, caption: arFeedback.caption, text: arFeedback.text, on: arFeedback.target.label } : { drawn: false };
  try {
    const res = await fetch('/api/reflect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cycle_id: r.cycle.id, user_reaction, ar_feedback }) });
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    fillPipe(ev, 'outcome', renderRep('outcome', j.outcome));
    const u = j.update;
    pipe('model_2 modify', 'object_cards', u.changed ? `${u.created ? 'Created' : 'Revised'} card <b>${esc(u.card.label)}</b> → v${u.card.version}` : '<span class="muted">Memory unchanged</span>', 'done');
    objectCards = j.object_cards;
    renderCards(u.card?.id);
  } catch (e) {
    fillPipe(ev, 'error', esc(e.message), 'error');
  }
  setTimeout(() => { if (phase !== 'cycle') arFeedback = null; }, 4000);
  if (!ended && phase !== 'complete') setPhase('perceiving');   // loop back to the first state
}

// ---------------- rendering ----------------
function pipe(op, rep, html, state) {
  const li = document.createElement('li');
  li.className = state;
  li.innerHTML = `<div class="op">${esc(op)}</div><div class="rep">${esc(rep)}</div><div class="val">${html}</div>`;
  els.pipeline.appendChild(li);
  li.scrollIntoView({ block: 'nearest' });
  return li;
}
function fillPipe(li, rep, html, state = 'done') {
  li.className = state;
  li.querySelector('.rep').textContent = rep;
  li.querySelector('.val').innerHTML = html;
}
function archivePipeline() {
  if (!els.pipeline.children.length) return;
  const d = document.createElement('details');
  d.innerHTML = `<summary>Cycle #${cycleNo - 1}</summary>`;
  const ol = document.createElement('ol'); ol.className = 'pipeline';
  ol.append(...els.pipeline.children);
  d.appendChild(ol);
  els.historyList.prepend(d);
}
function addHistory({ title, body }) { pipe(title, '', esc(body), 'done'); }

function renderEvent(ev, crop) {
  return `<img class="thumb" src="${crop}" alt=""/> <b>${esc(ev.type)}</b> ${esc(ev.label)}${ev.duration_ms ? ` · ${(ev.duration_ms / 1000).toFixed(1)} s` : ''}`;
}
function renderReaction(r) {
  const parts = [];
  if (r.explicit !== 'none') parts.push(`<b>${esc(r.explicit.replace('_', ' '))}</b>`);
  if (r.correction_text) parts.push(`“${esc(r.correction_text)}”`);
  r.utterances.forEach((u) => parts.push(`said “${esc(u.text)}”`));
  if (r.looked_at.length) parts.push('looked at ' + r.looked_at.map((l) => esc(l.label)).join(', '));
  if (r.handled.length) parts.push('handled ' + r.handled.map((l) => esc(l.label)).join(', '));
  return parts.join(' · ') || '<span class="muted">no visible reaction</span>';
}
function kv(obj, keys) {
  return '<dl>' + keys.filter((k) => obj[k] !== undefined && obj[k] !== '' && !(Array.isArray(obj[k]) && !obj[k].length))
    .map((k) => `<dt>${esc(k.replace(/_/g, ' '))}</dt><dd>${Array.isArray(obj[k]) ? obj[k].map(esc).join('<br/>') : esc(String(obj[k]))}</dd>`).join('') + '</dl>';
}
function bars(vec) {
  return '<div class="bars">' + vec.map((v, i) => `<div title="${EMBEDDING_DIMS[i]}: ${v.toFixed(2)}"><span style="height:${Math.round(v * 100)}%"></span></div>`).join('') + '</div>' +
    '<div class="muted small">top: ' + vec.map((v, i) => [v, EMBEDDING_DIMS[i]]).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([, d]) => d.replace(/_/g, ' ')).join(', ') + '</div>';
}
function renderRep(step, d) {
  switch (step) {
    case 'current_state': return kv(d, ['activity', 'task_goal', 'focus_object', 'user_intent', 'observations', 'uncertainty']);
    case 'object_embedding': return bars(d);
    case 'memory_match': return d.card_id
      ? `Matched <b>${esc(d.label)}</b> <span class="score">${d.similarity.toFixed(2)}</span>`
      : `<span class="muted">No remembered object above ${d.threshold} (best ${d.similarity.toFixed(2)})</span>`;
    case 'contextual_state': return kv(d, ['situation', 'is_known_object', 'relevant_memory', 'user_preferences', 'likely_need']);
    case 'feedback_strategy': return `${d.intervene ? '<b>Intervene</b>' : '<b>Stay quiet</b>'} · ${esc(d.modality)} · ${esc(d.form)} · urgency ${esc(d.urgency)}<div class="muted small">${esc(d.rationale)}</div>`;
    case 'feedback_text': return `<div class="guidance">${esc(d.text)}</div><div class="muted small">caption: ${esc(d.caption)}</div>`;
    case 'speech_feedback': return `🔊 “${esc(d.utterance)}” <span class="muted small">rate ${d.rate} · pitch ${d.pitch}</span>`;
    case 'outcome': return `<b class="${d.helped ? 'ok' : 'bad'}">${d.helped ? 'Helped' : 'Did not help'}</b> · ${esc(d.verdict)} · memory: ${esc(d.memory_action)}` + kv(d, ['correction', 'learned_preferences', 'learned_facts', 'rationale']);
    default: return esc(JSON.stringify(d));
  }
}
function renderCards(highlightId) {
  $('cardCount').textContent = objectCards.length ? `(${objectCards.length})` : '';
  els.cards.innerHTML = objectCards.length ? '' : '<p class="muted small">No remembered objects yet. Cards are created after interactions worth remembering.</p>';
  for (const c of [...objectCards].reverse()) {
    const div = document.createElement('div');
    div.className = 'card' + (c.id === highlightId ? ' flash' : '');
    div.innerHTML = `
      <div class="card-head">${c.thumbnail ? `<img class="thumb" src="${c.thumbnail}" alt=""/>` : ''}<div><b>${esc(c.label)}</b> <span class="muted small">v${c.version}</span><div class="small">${esc(c.description)}</div></div></div>
      ${kv(c, ['facts', 'user_preferences', 'corrections'])}
      <details><summary class="small">history &amp; earlier versions (${c.revisions.length})</summary>
        <ul class="small">${c.history.map((h) => `<li>${esc(h.t.slice(11, 16))} — ${esc(h.note)}</li>`).join('')}</ul>
        ${c.revisions.slice().reverse().map((r) => `<div class="rev small"><b>v${r.version}</b> ${esc(r.label)}: ${esc([...r.facts, ...r.user_preferences].join('; '))}</div>`).join('')}
      </details>`;
    els.cards.appendChild(div);
  }
}
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }

fetch('/api/cards').then((r) => r.json()).then((c) => { objectCards = c; renderCards(); });
