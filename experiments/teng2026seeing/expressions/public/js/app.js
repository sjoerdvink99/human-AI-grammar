// Orchestrates the single process of the design as a repeating cycle.
import { Sensors, tool1Transcribe } from './sensors.js';
import { tool2SelectAttention, findFixation, gazeStats } from './tools.js';
import { model4Speak, tool4RenderAR, drawAR } from './feedback.js';

const OBSERVE_MS = 6000;   // window for tool_2 to find an attention event after detections
const REACTION_MS = 6000;  // window for [human act]
const $ = (id) => document.getElementById(id);

// Steps in process order (ids map to the grammar).
const STEPS = [
  { key: 'model_1_extract', actor: 'model_1', op: 'extract', out: 'object_detections*' },
  { key: 'tool_1_translate', actor: 'tool_1', op: 'translate', out: 'user_instruction' },
  { key: 'tool_2_select', actor: 'tool_2', op: 'select', out: 'attention_event' },
  { key: 'model_2_extract', actor: 'model_2', op: 'extract', gen: true, out: 'current_state' },
  { key: 'model_3_translate', actor: 'model_3', op: 'translate', out: 'object_embedding' },
  { key: 'tool_3_match', actor: 'tool_3', op: 'match', out: 'memory_match' },
  { key: 'model_2_compose', actor: 'model_2', op: 'compose', gen: true, out: 'contextual_state' },
  { key: 'model_2_select', actor: 'model_2', op: 'select', out: 'feedback_strategy' },
  { key: 'model_2_generate', actor: 'model_2', op: 'generate', gen: true, out: 'feedback_text' },
  { key: 'model_4_translate', actor: 'model_4', op: 'translate', out: 'speech_feedback' },
  { key: 'tool_4_translate', actor: 'tool_4', op: 'translate', out: 'ar_feedback' },
  { key: 'human_act', actor: 'human', op: 'act', out: 'user_reaction' },
  { key: 'model_2_evaluate', actor: 'model_2', op: 'evaluate', gen: true, out: 'outcome' },
  { key: 'model_2_modify', actor: 'model_2', op: 'modify', gen: true, out: 'object_cards*' },
];

const sensors = new Sensors($('video'), $('stage'));
const canvas = $('overlay');
const ctx = canvas.getContext('2d');

const ui = {
  running: false,
  auto: false,
  stopRequested: false,
  detections: [], detectionsAt: 0,
  ar: null,            // ar_feedback spec currently displayed
  cycle: null,         // current cycle record
  history: [],         // completed/aborted cycles (earlier rounds kept for comparison)
  viewing: null,       // cycle shown in the trace panel
  cards: [], dims: [],
  reaction: null,
};

// ---------------- API ----------------
async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
async function refreshCards(flashId) {
  const j = await (await fetch('/api/cards')).json();
  ui.cards = j.object_cards; ui.dims = j.dims;
  renderCards(flashId);
}

// ---------------- cycle ----------------
function newCycle() {
  const c = { n: ui.history.length + 1, started: new Date(), steps: {}, reps: {}, status: 'running' };
  for (const s of STEPS) c.steps[s.key] = { status: 'pending' };
  ui.cycle = c; ui.viewing = c;
  $('cycle-label').textContent = `cycle #${c.n}`;
  renderTrace();
  return c;
}

async function step(c, key, fn, summarize) {
  if (ui.stopRequested) throw new StopError();
  const s = c.steps[key];
  s.status = 'running'; s.t0 = performance.now(); setStatus(`${key.replace(/_/g, ' ')}…`, true); renderTrace();
  try {
    const out = await fn();
    s.status = out?.__skipped ? 'skipped' : 'done';
    s.ms = Math.round(performance.now() - s.t0);
    s.output = out?.__skipped ? out.value : out;
    s.summary = summarize ? summarize(s.output) : '';
    renderTrace();
    return s.output;
  } catch (e) {
    s.status = 'error'; s.ms = Math.round(performance.now() - s.t0); s.summary = e.message; renderTrace();
    throw e;
  }
}
class StopError extends Error { constructor() { super('stopped'); } }
class NoAttention extends Error { constructor() { super('no attention event'); } }

async function runCycle() {
  const c = newCycle();
  const t0 = performance.now();
  const R = c.reps;
  try {
    // state 1: video_stream_1 + audio_stream_1 + gaze_points_1* + object_cards_1*
    R.frame = sensors.captureFrame();

    // [model_1 extract] -> object_detections*
    const det = await step(c, 'model_1_extract', () => post('/api/model_1/extract', { frame: R.frame }),
      (o) => `${o.object_detections.length} objects: ${o.object_detections.map((d) => d.label).join(', ')}`);
    R.object_detections = det.object_detections;
    ui.detections = R.object_detections; ui.detectionsAt = performance.now(); ui.ar = null;

    // [tool_1 translate] + [tool_2 select]: observe until an attention event (or time out -> restart in code)
    c.steps.tool_1_translate.status = 'running'; c.steps.tool_2_select.status = 'running';
    setStatus('watching gaze & listening…', true); renderTrace();
    const obsStart = performance.now();
    let attention = null, instruction = '';
    while (performance.now() - obsStart < OBSERVE_MS || sensors.isSpeaking) {
      if (ui.stopRequested) throw new StopError();
      instruction = tool1Transcribe(sensors, t0);
      // only fixations that happened after the detections were shown count
      attention = tool2SelectAttention(sensors.gazeSince(ui.detectionsAt), R.object_detections, instruction);
      if (attention && !sensors.isSpeaking) break;
      await sleep(200);
    }
    await step(c, 'tool_1_translate', async () => instruction, (o) => (o ? `“${o}”` : '(nothing said)'));
    R.user_instruction = instruction;
    await step(c, 'tool_2_select', async () => attention,
      (o) => (o ? `${o.label} via ${o.trigger.replace('_', ' ')}${o.dwell_ms ? ` (${o.dwell_ms} ms)` : ''}` : 'no attention event → restart'));
    if (!attention) throw new NoAttention();
    R.attention_event = attention;

    // [model_2 extract]~ -> current_state
    const cs = await step(c, 'model_2_extract', () => post('/api/model_2/extract', {
      frame: R.frame, object_detections: R.object_detections, user_instruction: R.user_instruction, attention_event: R.attention_event,
    }), (o) => `${o.current_state.focus_object.label}: ${o.current_state.user_intent}`);
    R.current_state = cs.current_state;

    // [model_3 translate] -> object_embedding
    const emb = await step(c, 'model_3_translate', () => post('/api/model_3/translate', { current_state: R.current_state }),
      (o) => `${o.object_embedding.length}-d vector`);
    R.object_embedding = emb.object_embedding;

    // [tool_3 match] -> memory_match
    const mm = await step(c, 'tool_3_match', () => post('/api/tool_3/match', { current_state: R.current_state, object_embedding: R.object_embedding }),
      (o) => (o.memory_match.matched ? `matched “${o.memory_match.card.name}” (cos ${o.memory_match.similarity})` : `no match (best cos ${o.memory_match.similarity})`));
    R.memory_match = mm.memory_match;

    // [model_2 compose]~ -> contextual_state
    const ctxs = await step(c, 'model_2_compose', () => post('/api/model_2/compose', { current_state: R.current_state, memory_match: R.memory_match }),
      (o) => o.contextual_state.summary);
    R.contextual_state = ctxs.contextual_state;

    // [model_2 select] -> feedback_strategy
    const fs = await step(c, 'model_2_select', () => post('/api/model_2/select', { contextual_state: R.contextual_state }),
      (o) => `${o.feedback_strategy.strategy} (${o.feedback_strategy.modality}) — ${o.feedback_strategy.reason}`);
    R.feedback_strategy = fs.feedback_strategy;

    // [model_2 generate]~ -> feedback_text
    const silent = R.feedback_strategy.strategy === 'stay_silent';
    const ft = await step(c, 'model_2_generate', async () => {
      const r = await post('/api/model_2/generate', { contextual_state: R.contextual_state, feedback_strategy: R.feedback_strategy });
      return silent ? { __skipped: true, value: r } : r;
    }, (o) => (o.feedback_text ? `“${o.feedback_text}”` : '(silent)'));
    R.feedback_text = ft.feedback_text;
    $('feedback-text').textContent = R.feedback_text || '(assistant stayed silent)';
    $('feedback-text').classList.toggle('muted', !R.feedback_text);

    // [model_4 translate] -> speech_feedback
    const wantsSpeech = R.feedback_strategy.modality !== 'ar';
    let spoken = { done: Promise.resolve(), utterance: null };
    await step(c, 'model_4_translate', async () => {
      spoken = model4Speak(R.feedback_text, { enabled: wantsSpeech && $('chk-voice').checked });
      return spoken.utterance ? spoken.utterance : { __skipped: true, value: null };
    }, (o) => (o ? `speaking (${o.voice})` : 'no speech'));
    R.speech_feedback = spoken.utterance;

    // [tool_4 translate] -> ar_feedback
    const ar = await step(c, 'tool_4_translate', async () => tool4RenderAR({
      contextual_state: R.contextual_state, feedback_strategy: R.feedback_strategy, feedback_text: R.feedback_text, bbox: R.attention_event.bbox,
    }), (o) => `highlight + ${o.callout.text ? 'callout' : 'badge'}`);
    R.ar_feedback = ar; ui.ar = ar;

    // [human act] -> user_reaction (multimodal reaction window)
    R.user_reaction = await step(c, 'human_act', () => reactionWindow(spoken.done, R),
      (o) => `${o.speech ? `said “${o.speech}”` : 'said nothing'} · gaze on object ${Math.round(o.gaze.on_object_ratio * 100)}%${o.dismissed ? ' · dismissed' : ''}`);

    // [model_2 evaluate]~ -> outcome
    const oc = await step(c, 'model_2_evaluate', () => post('/api/model_2/evaluate', {
      contextual_state: R.contextual_state, user_reaction: R.user_reaction, feedback_text: R.feedback_text,
    }), (o) => `${o.outcome.result}, helpfulness ${o.outcome.helpfulness.toFixed(2)}`);
    R.outcome = oc.outcome;

    // [model_2 modify]~ -> object_cards* (back to the start state)
    const md = await step(c, 'model_2_modify', () => post('/api/model_2/modify', {
      contextual_state: R.contextual_state, user_reaction: R.user_reaction, outcome: R.outcome,
      object_embedding: R.object_embedding, current_focus: R.current_state.focus_object,
    }), (o) => `${o.applied.action}${o.applied.card ? ` “${o.applied.card.name}”` : ''}`);
    ui.cards = md.object_cards;
    renderCards(md.applied.card?.id);
    c.status = 'done';
  } catch (e) {
    c.status = e instanceof NoAttention ? 'no-attention' : e instanceof StopError ? 'stopped' : 'error';
    c.error = e.message;
    if (c.status === 'error') console.error(e);
  } finally {
    for (const s of Object.values(c.steps)) if (s.status === 'running') s.status = c.status === 'no-attention' ? 'done' : 'error';
    ui.history.unshift(c);
    renderTrace(); renderHistory();
    setTimeout(() => { if (ui.ar === c.reps.ar_feedback) ui.ar = null; }, 4000);
  }
  return c;
}

function reactionWindow(speechDone, R) {
  return new Promise((resolve) => {
    const bar = $('reaction-bar');
    const meter = $('reaction-meter');
    const start = performance.now();
    let dismissed = false, finished = false;
    bar.classList.remove('hidden');
    const finish = async () => {
      if (finished) return; finished = true;
      clearInterval(timer);
      bar.classList.add('hidden');
      $('btn-dismiss').onclick = null; $('btn-done').onclick = null;
      if (dismissed) { speechSynthesis?.cancel?.(); ui.ar = null; }
      resolve({
        frame: sensors.captureFrame(512),
        speech: tool1Transcribe(sensors, start),
        gaze: gazeStats(sensors.gazeSince(start), R.attention_event.bbox, R.ar_feedback.callout.box),
        dismissed,
        duration_ms: Math.round(performance.now() - start),
      });
    };
    $('btn-dismiss').onclick = () => { dismissed = true; finish(); };
    $('btn-done').onclick = finish;
    // window: while the assistant speaks, then REACTION_MS more
    let speechEnded = null;
    speechDone.then(() => { speechEnded = performance.now(); });
    const timer = setInterval(() => {
      if (ui.stopRequested) return finish();
      const base = speechEnded ?? performance.now();
      const p = speechEnded ? (performance.now() - base) / REACTION_MS : 0;
      meter.style.width = `${Math.min(100, p * 100)}%`;
      if (speechEnded && performance.now() - speechEnded > REACTION_MS && !sensors.isSpeaking) finish();
    }, 100);
  });
}

async function loop() {
  if (ui.running) return;
  ui.running = true; ui.stopRequested = false; syncButtons();
  try {
    do {
      if (!sensors.ready) break;
      await runCycle();
      if (ui.auto && !ui.stopRequested) await sleep(800);
    } while (ui.auto && !ui.stopRequested);
  } finally {
    ui.running = false; ui.stopRequested = false; syncButtons(); setStatus('idle');
  }
}

// ---------------- rendering ----------------
function setStatus(text, running = false) {
  const p = $('status-pill'); p.textContent = text; p.classList.toggle('running', running);
}
function syncButtons() {
  const ready = sensors.ready;
  $('btn-once').disabled = !ready || ui.running;
  $('chk-auto').disabled = !ready;
  $('btn-stop').disabled = !ui.running;
}

function renderTrace() {
  const c = ui.viewing;
  const list = $('trace');
  if (!c) { list.innerHTML = ''; return; }
  $('cycle-label').textContent = `cycle #${c.n}${c.status !== 'running' ? ` · ${c.status}` : ''}`;
  const open = new Set([...list.querySelectorAll('li.open')].map((li) => li.dataset.key));
  list.innerHTML = '';
  for (const s of STEPS) {
    const st = c.steps[s.key];
    const li = document.createElement('li');
    li.dataset.key = s.key;
    li.className = `${st.status}${open.has(s.key) ? ' open' : ''}`;
    const kind = s.actor.split('_')[0];
    li.innerHTML = `
      <div class="op"><span><span class="actor ${kind}">[${s.actor} ${s.op}]</span>${s.gen ? '<span class="gen">~</span>' : ''}
        <span class="out-name">→ ${s.out}</span></span><span class="time">${st.ms != null ? `${(st.ms / 1000).toFixed(1)}s` : st.status === 'running' ? '…' : ''}</span></div>
      <div class="summary">${esc(st.summary || '')}</div>`;
    if (st.output !== undefined) {
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(st.output, (k, v) => (k === 'frame' ? '[jpeg]' : k === 'embedding' ? `[${v.length} numbers]` : v), 2);
      li.appendChild(pre);
      if (s.key === 'model_3_translate' && st.output?.object_embedding) li.querySelector('.summary').appendChild(bars(st.output.dims, st.output.object_embedding));
    }
    li.querySelector('.op').onclick = () => li.classList.toggle('open');
    list.appendChild(li);
  }
}

function bars(dims, values) {
  const d = document.createElement('div');
  d.className = 'bars';
  values.forEach((v, i) => { if (v < 0.15) return; d.insertAdjacentHTML('beforeend', `<span>${dims[i]}</span><div class="bar"><span style="width:${v * 100}%"></span></div>`); });
  return d;
}

function renderCards(flashId) {
  const el = $('cards');
  $('card-count').textContent = `${ui.cards.length} card${ui.cards.length === 1 ? '' : 's'}`;
  if (!ui.cards.length) { el.innerHTML = '<span class="muted">No objects remembered yet. Cards are created by [model_2 modify] at the end of each cycle.</span>'; return; }
  el.innerHTML = '';
  for (const c of [...ui.cards].sort((a, b) => b.last_seen.localeCompare(a.last_seen))) {
    const div = document.createElement('div');
    div.className = `card${c.id === flashId ? ' flash' : ''}`;
    div.innerHTML = `<button class="del" title="Forget">✕</button>
      <h3>${esc(c.name)}</h3><div class="lbl">${esc(c.label)} · ${esc(c.id)}</div>
      <p>${esc(c.description)}</p>
      <div>${(c.attributes || []).map((a) => `<span class="chip">${esc(a)}</span>`).join('')}</div>
      ${c.notes?.length ? `<ul>${c.notes.slice(-4).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      ${c.user_preferences?.length ? `<div class="meta">prefs: ${c.user_preferences.map(esc).join('; ')}</div>` : ''}
      <div class="meta">${c.interactions?.length || 0} interactions · last seen ${new Date(c.last_seen).toLocaleTimeString()}</div>`;
    div.querySelector('.del').onclick = async () => { await fetch(`/api/cards/${c.id}`, { method: 'DELETE' }); refreshCards(); };
    el.appendChild(div);
  }
}

function renderHistory() {
  const el = $('history');
  el.innerHTML = '';
  for (const c of ui.history) {
    const r = c.reps;
    const d = document.createElement('div');
    d.className = 'hist';
    d.innerHTML = `<div class="hrow"><b>#${c.n} ${esc(r.attention_event?.label || '—')}</b><span class="muted">${c.status} · ${c.started.toLocaleTimeString()}</span></div>
      <div class="muted">${esc(r.feedback_strategy?.strategy || '')} ${r.feedback_text ? `“${esc(r.feedback_text)}”` : ''} ${r.outcome ? `→ ${r.outcome.result}` : ''}</div>`;
    d.onclick = () => { ui.viewing = c; renderTrace(); };
    el.appendChild(d);
  }
}

function renderTranscript() {
  const recent = sensors.speech.slice(-3).map((s) => esc(s.text)).join(' · ');
  $('transcript').innerHTML = (recent || '') + (sensors.interim ? ` <span class="interim">${esc(sensors.interim)}</span>` : '') || '<span class="muted">transcript appears here</span>';
}

// Overlay: detections (model_1), gaze cursor, AR feedback (tool_4)
function frame() {
  const rect = sensors.contentRect();
  const stageRect = $('stage').getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(stageRect.width * dpr)) { canvas.width = Math.round(stageRect.width * dpr); canvas.height = Math.round(stageRect.height * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, stageRect.width, stageRect.height);
  ctx.save();
  ctx.translate(rect.left - stageRect.left, rect.top - stageRect.top);
  const W = rect.width, H = rect.height;
  sensors.tickGaze();
  if ($('chk-boxes').checked && ui.detections.length && !ui.ar) {
    const age = (performance.now() - ui.detectionsAt) / 1000;
    ctx.globalAlpha = Math.max(0.25, 1 - age / 20);
    for (const d of ui.detections) {
      const [x, y, w, h] = d.bbox;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
      ctx.strokeRect(x * W, y * H, w * W, h * H);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.font = '12px system-ui';
      const tw = ctx.measureText(d.label).width + 8;
      ctx.fillRect(x * W, y * H - 16, tw, 16);
      ctx.fillStyle = '#fff'; ctx.fillText(d.label, x * W + 4, y * H - 4);
    }
    ctx.globalAlpha = 1;
  }
  drawAR(ctx, ui.ar, W, H);
  ctx.restore();

  const g = sensors.gaze[sensors.gaze.length - 1];
  const dot = $('gaze-dot');
  if (g && performance.now() - g.t < 3000) {
    dot.style.display = 'block';
    dot.style.left = `${rect.left - stageRect.left + g.x * W}px`;
    dot.style.top = `${rect.top - stageRect.top + g.y * H}px`;
    dot.classList.toggle('fixating', !!findFixation(sensors.gazeSince(performance.now() - 1200)));
  } else dot.style.display = 'none';
  requestAnimationFrame(frame);
}

// ---------------- wiring ----------------
function onSourceReady() {
  $('stage-empty').classList.add('hidden');
  $('mic-state').textContent = sensors.speechSupported ? 'mic: listening' : 'mic: no speech recognition (type instead)';
  $('mic-state').classList.toggle('on', sensors.speechSupported);
  syncButtons();
}
$('btn-camera').onclick = async () => {
  try { await sensors.startCamera(); onSourceReady(); } catch (e) { alert(`Camera/mic unavailable: ${e.message}`); }
};
$('file-video').onchange = async (e) => { const f = e.target.files[0]; if (f) { await sensors.loadFile(f); onSourceReady(); } };
$('btn-once').onclick = () => { ui.auto = false; $('chk-auto').checked = false; loop(); };
$('chk-auto').onchange = (e) => { ui.auto = e.target.checked; if (ui.auto) loop(); };
$('btn-stop').onclick = () => { ui.stopRequested = true; ui.auto = false; $('chk-auto').checked = false; speechSynthesis?.cancel?.(); };
$('btn-clear-cards').onclick = async () => { if (confirm('Forget all remembered objects?')) { await fetch('/api/cards', { method: 'DELETE' }); refreshCards(); } };
$('say-form').onsubmit = (e) => { e.preventDefault(); sensors.pushSpeech($('say-input').value.trim()); $('say-input').value = ''; };
sensors.onSpeech = renderTranscript;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

refreshCards();
requestAnimationFrame(frame);
