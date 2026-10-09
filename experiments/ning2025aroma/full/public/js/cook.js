// Processes 2–7 at cooking time.
import { api, get } from './api.js';
import { tool3_listen, tool4_speak, tool4_cancel, canListen, stopListening, isListening, resumeSpeech } from './speech.js';
import { SegmentPlayer } from './player.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const MONITOR_INTERVAL_MS = 2000;     // process 2: "approximately every two seconds"
const FOLLOWUP_WINDOW_MS = 60000;     // process 4: return to monitoring after inactivity

const S = {
  session: null,
  recipe: null,          // recipe_knowledge_1
  camera_stream: null,   // camera_stream_1
  monitoring: false,
  thread: null,          // open conversation thread for process 4 { id, answers[] }
  followupTimer: null,
  busy: false,
  player: null,
};

export async function refreshRecipes(selectId) {
  const list = await get('/api/recipes');
  const ready = list.filter((r) => r.ready);
  $('#recipe-select').innerHTML = ready.length
    ? ready.map((r) => `<option value="${r.id}">${esc(r.title)}</option>`).join('')
    : '<option value="">No prepared recipes — use "Prepare a recipe video" first</option>';
  if (selectId) $('#recipe-select').value = selectId;
  $('#start-btn').disabled = !ready.length;
}

export function initCook() {
  S.player = new SegmentPlayer($('#clip-video'), {
    onState: (s) => { $('#playback-state').textContent = s; },
  });
  $('#start-btn').addEventListener('click', startSession);
  $('#talk-btn').addEventListener('click', () => voice(S.thread ? 'followup' : 'ask'));
  $('#recall-btn').addEventListener('click', () => voice('recall'));
  $('#clip-btn').addEventListener('click', () => voice('clip'));
  $('#playback-btn').addEventListener('click', () => voice('playback'));
  $('#accept-btn').addEventListener('click', () => endThread('Okay.'));
  $('#monitor-btn').addEventListener('click', () => setMonitoring(!S.monitoring));
  $('#hush-btn').addEventListener('click', () => { tool4_cancel(); stopListening(); });
  $('#type-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const text = $('#type-input').value.trim();
    if (!text) return;
    $('#type-input').value = '';
    let mode = $('#type-mode').value;
    if (mode === 'ask' && S.thread) mode = 'followup';
    handle(mode, text);
  });
  document.addEventListener('keydown', (ev) => {
    if (!S.session || ev.target.closest('input, select, textarea') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const map = { ' ': () => $('#talk-btn').click(), r: () => $('#recall-btn').click(), v: () => $('#clip-btn').click(),
      p: () => !$('#playback-btn').disabled && $('#playback-btn').click(), m: () => $('#monitor-btn').click(),
      d: () => S.thread && $('#accept-btn').click(), Escape: () => $('#hush-btn').click() };
    const f = map[ev.key.length === 1 ? ev.key.toLowerCase() : ev.key];
    if (f) { ev.preventDefault(); f(); }
  });
}

function status(text, kind = '') {
  const el = $('#status');
  el.textContent = text;
  el.className = `status ${kind}`;
}

function log(kind, who, text, meta = '', extra = '') {
  const li = document.createElement('li');
  li.className = kind;
  li.innerHTML = `<span class="who">${esc(who)}:</span>${esc(text)}${meta ? `<span class="meta">${esc(meta)}</span>` : ''}${extra}`;
  $('#log').prepend(li);
  return li;
}

async function startSession() {
  const recipeId = $('#recipe-select').value;
  if (!recipeId) return;
  const { session, recipe_knowledge } = await api('/api/sessions', { body: { recipeId } });
  S.session = session; S.recipe = recipe_knowledge;
  $('#start-panel').hidden = true;
  $('#session-panel').hidden = false;
  $('#recipe-steps').innerHTML = S.recipe.steps.map((s) => `<li id="step-${s.index}" value="${s.index}">${esc(s.text)}</li>`).join('');
  try {
    S.camera_stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
    $('#camera').srcObject = S.camera_stream;
    setMonitoring(true);
  } catch (e) {
    log('alert', 'System', `Camera unavailable (${e.message}). Questions still work without the camera.`);
  }
  const intro = `Session started for ${S.recipe.title}. Press space to ask a question${canListen ? '' : ' — speech recognition is not available in this browser, please type in the text field'}.`;
  status(intro);
  tool4_speak(intro);
  $('#talk-btn').focus();
}

/** tool_4 speak, but never wait longer than the text could plausibly take (some browsers never fire 'end'). */
const spoken = (text) => Promise.race([tool4_speak(text), new Promise((r) => setTimeout(r, 1500 + 90 * String(text).length))]);

// ============================================================ process 2

function setMonitoring(on) {
  if (on && !S.camera_stream) return;
  S.monitoring = on;
  const b = $('#monitor-btn');
  b.setAttribute('aria-pressed', String(on));
  b.firstChild.textContent = on ? 'Monitoring on ' : 'Monitoring off ';
  if (on) monitorLoop();
}

function captureFrame() {
  const v = $('#camera');
  if (!v.videoWidth) return null;
  const w = 768, h = Math.round((768 * v.videoHeight) / v.videoWidth);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  c.getContext('2d').drawImage(v, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.75);
}

let loopRunning = false;
async function monitorLoop() {
  if (loopRunning) return;
  loopRunning = true;
  try {
    while (S.monitoring) {
      const t0 = Date.now();
      const frame = captureFrame();
      if (frame) {
        try {
          // model_3 extract~ → model_3 evaluate → tool_6 compose → model_4 generate~ (server)
          const r = await api(`/api/sessions/${S.session.id}/observe`, { body: { frame } });
          showObservation(r);
          if (r.alert) {
            log('alert', 'Alert', r.alert, `${r.alignment.status}: ${r.alignment.deviation}`);
            status(r.alert, 'alert');
            tool4_speak(r.alert, { priority: 'alert' }); // tool_4 translate → alert_audio_1
          }
        } catch (e) { console.warn('monitor', e); }
      }
      await new Promise((r) => setTimeout(r, Math.max(250, MONITOR_INTERVAL_MS - (Date.now() - t0))));
    }
  } finally { loopRunning = false; }
}

function showObservation({ scene_observation, alignment }) {
  $('#scene-observation').textContent = scene_observation;
  const step = S.recipe.steps.find((s) => s.index === alignment.step_index);
  $('#current-step').textContent = step ? `${step.index}: ${step.text}` : 'unknown';
  $('#alignment').textContent = `${alignment.status.replace('_', ' ')} (confidence ${Math.round(alignment.confidence * 100)}%)${alignment.deviation ? ' — ' + alignment.deviation : ''}`;
  document.querySelectorAll('#recipe-steps li').forEach((li) => li.classList.toggle('current', li.id === `step-${alignment.step_index}`));
}

// ============================================================ voice entry (tool_3)

const PROMPTS = {
  ask: 'Listening for your question.',
  followup: 'Listening.',
  recall: 'What would you like to know about earlier?',
  clip: 'Which part of the video?',
  playback: 'Video command?',
};
const BTN = { ask: '#talk-btn', followup: '#talk-btn', recall: '#recall-btn', clip: '#clip-btn', playback: '#playback-btn' };

async function voice(mode) {
  if (isListening()) { stopListening(); return; }
  if (!canListen) { $('#type-mode').value = mode === 'followup' ? 'ask' : mode; $('#type-input').focus(); status('Speech recognition unavailable — type and press Enter.'); return; }
  clearTimeout(S.followupTimer);
  const btn = $(BTN[mode]);
  btn.classList.add('listening');
  status(PROMPTS[mode]);
  try {
    // human specify → (utterance | followup | memory_request | clip_request | playback_command : instruction audio)
    // tool_3 translate → text
    const text = await tool3_listen({ onInterim: (t) => status(`Heard: ${t}`) });
    btn.classList.remove('listening');
    if (!text) { status('I did not hear anything.'); resumeSpeech(); armFollowupTimer(); return; }
    await handle(mode, text);
  } catch (e) {
    btn.classList.remove('listening');
    status(e.message, 'alert');
    resumeSpeech();
  }
}

async function handle(mode, text) {
  if (mode === 'playback') return playback(text);
  if (S.busy) { status('Still working on the last request…'); return; }
  S.busy = true;
  try {
    if (mode === 'ask') await ask(text);
    else if (mode === 'followup') await followup(text);
    else if (mode === 'recall') await recall(text);
    else if (mode === 'clip') await findClip(text);
  } catch (e) {
    status(`Sorry, something went wrong: ${e.message}`, 'alert');
    tool4_speak('Sorry, something went wrong. Please try again.');
  } finally { S.busy = false; resumeSpeech(); }
}

// ============================================================ process 3

async function ask(query) {
  log('cook', 'You', query);
  status('Thinking…');
  const r = await api(`/api/sessions/${S.session.id}/ask`, { body: { query } });
  S.thread = { id: r.thread_id, answers: [r.answer], li: null };
  S.thread.li = log('assistant', 'Assistant', r.answer, `request type: ${r.event}`,
    `<details><summary>Grounded prompt</summary><pre>${esc(r.grounded_prompt)}</pre></details>`);
  status(r.answer);
  setFollowupAvailable(true);
  armFollowupTimer();
  spoken(r.answer).then(armFollowupTimer); // tool_4 translate → spoken_answer_1
}

// ============================================================ process 4 (loop)

function setFollowupAvailable(on) {
  $('#accept-btn').hidden = !on;
  $('#talk-btn').firstChild.textContent = on ? 'Follow up ' : 'Ask ';
}
function armFollowupTimer() {
  clearTimeout(S.followupTimer);
  if (S.thread) S.followupTimer = setTimeout(() => endThread(), FOLLOWUP_WINDOW_MS);
}
async function endThread(say) {
  if (!S.thread) return;
  const id = S.thread.id;
  S.thread = null;
  clearTimeout(S.followupTimer);
  setFollowupAvailable(false);
  api(`/api/sessions/${S.session.id}/threads/${id}/close`, { body: {} }).catch(() => {});
  status(S.monitoring ? 'Monitoring.' : 'Ready.');
  if (say) tool4_speak(say);
}

async function followup(followup_text) {
  log('cook', 'You (follow-up)', followup_text);
  status('Thinking…');
  const r = await api(`/api/sessions/${S.session.id}/followup`, { body: { thread_id: S.thread.id, followup_text } });
  if (r.closed) { await endThread('Okay.'); return; }
  S.thread.answers = r.answers;
  log('assistant', `Assistant (revised, v${r.version})`, r.answer, `follow-up type: ${r.followup_event}`,
    `<details><summary>Earlier versions</summary><ol>${r.answers.slice(0, -1).map((a) => `<li>${esc(a)}</li>`).join('')}</ol></details>`);
  status(r.answer);
  armFollowupTimer();
  spoken(r.answer).then(armFollowupTimer); // tool_4 translate → followup_audio_1
}

// ============================================================ process 5

async function recall(memory_query) {
  log('cook', 'You (recall)', memory_query);
  status('Checking the session history…');
  const r = await api(`/api/sessions/${S.session.id}/recall`, { body: { memory_query } });
  log('assistant', 'Assistant (history)', r.memory_answer, `${r.memory_evidence.history.length} session entries used`);
  status(r.memory_answer);
  spoken(r.memory_answer); // tool_4 translate → memory_answer_audio_1
}

// ============================================================ process 6

async function findClip(clip_query) {
  log('cook', 'You (video)', clip_query);
  status('Finding that part of the video…');
  const r = await api(`/api/sessions/${S.session.id}/clip`, { body: { clip_query } });
  const sel = r.clip_selection;
  $('#clip-info').textContent = `Steps ${sel.step_index}${sel.end_step_index !== sel.step_index ? '–' + sel.end_step_index : ''} (${sel.start.toFixed(1)}–${sel.end.toFixed(1)} s): ${sel.text}`;
  log('assistant', 'Assistant (video)', sel.reason || `Playing step ${sel.step_index}.`, `segment ${sel.start.toFixed(1)}–${sel.end.toFixed(1)} s`);
  await S.player.select(r.video_url, sel.start, sel.end, sel.text);
  $('#playback-btn').disabled = false;
  // announce first, then play (tool_5 execute → clip_1) so speech and video audio don't overlap
  spoken(sel.reason || 'Playing that part now.')
    .then(() => { if (S.player.playback_state === 'stopped') return S.player.playSegment(r.video_url, sel.start, sel.end, sel.text); })
    .catch((e) => status(`Could not play the clip: ${e.message}`, 'alert'));
}

// ============================================================ process 7

function playback(playback_instruction) {
  const r = S.player.execute(playback_instruction); // tool_5 execute → playback_state_1
  if (r.error) { status(r.error); tool4_speak(r.error); return; }
  status(`Video ${r.playback_state}${r.command === 'slower' || r.command === 'faster' ? `, speed ${$('#clip-video').playbackRate}×` : ''}.`);
}
