// On the trip — processes 3, 4, 5, 6 in a browser simulation of the glasses.
import { api, $, esc, toast } from './api.js';
import { startAudio, ambientFeatures, speechFeatures, level } from './audio.js';
import { startSpeech, speechSupported, listen, cancelListen, inject, recentSpeech, onSpeechState } from './speech.js';

const video = $('#fpv');
const gaze = { x: 0.5, y: 0.5 };       // gaze_1 (simulated by the pointer)
let location = null;                    // location_1 (geolocation; label from "Place")
let started = false, tickTimer = null, analyzing = false;
let phase = 'idle';                     // idle | invitation | saving | dialogue
let pending = null;                     // { photoId, origin, timestamp, ambient, location }
let lastDetections = [];
let renderMoments = () => {};

export function initGlasses(state, { onMomentsChanged }) {
  renderMoments = onMomentsChanged;
  $('#btn-start').onclick = () => start(true);
  $('#video-file').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    video.srcObject = null; video.src = URL.createObjectURL(f); video.play();
    start(false);
  };
  const fov = $('#fov');
  fov.addEventListener('mousemove', (e) => {
    const r = fov.getBoundingClientRect();
    gaze.x = (e.clientX - r.left) / r.width; gaze.y = (e.clientY - r.top) / r.height;
    const d = $('#gaze-dot'); d.style.display = 'block'; d.style.left = `${gaze.x * 100}%`; d.style.top = `${gaze.y * 100}%`;
  });
  // Ring mouse
  $('#btn-capture').onclick = manualCapture;
  $('#btn-dismiss').onclick = dismiss;
  document.addEventListener('keydown', (e) => {
    if (!$('#during').classList.contains('active') || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'c' || e.key === 'C') manualCapture();
    if (e.key === 'Escape') dismiss();
  });
  $('#say').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.value.trim()) { inject(e.target.value.trim()); e.target.value = ''; }
  });
  $('#auto').onchange = schedule; $('#interval').onchange = schedule;
  $('#show-boxes').onchange = drawOverlay;
  onSpeechState((s) => ($('#mic-state').textContent = s));
  if (!speechSupported) $('#mic-state').textContent = 'Speech recognition not available in this browser — type instead.';
  setInterval(() => { if (started) hudStatus(); }, 500);
}

async function start(useCamera) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: useCamera ? { width: 1280, height: 720 } : false, audio: true });
    if (useCamera) { video.src = ''; video.srcObject = stream; }
    if (!started) await startAudio(new MediaStream(stream.getAudioTracks()));
  } catch (e) { toast(`Could not access ${useCamera ? 'camera/' : ''}microphone: ${e.message}`); if (useCamera) return; }
  $('#fov-placeholder').classList.add('hidden');
  if (!started) {
    started = true;
    startSpeech();
    navigator.geolocation?.watchPosition((p) => (location = { lat: p.coords.latitude, lon: p.coords.longitude }), () => {}, { enableHighAccuracy: false });
  }
  $('#btn-start').textContent = 'Glasses running';
  schedule();
}

function currentLocation() {
  const label = $('#place').value.trim();
  return location || label ? { ...(location || {}), label: label || null } : null;
}

function schedule() {
  clearInterval(tickTimer);
  if (started && $('#auto').checked) tickTimer = setInterval(tick, Math.max(5, +$('#interval').value || 12) * 1000);
}

// ---------- frame helpers ----------
function grabFrame(maxW = 768) {
  const w = Math.min(maxW, video.videoWidth || 640), h = Math.round(w * ((video.videoHeight || 360) / (video.videoWidth || 640)));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.85);
}
function grayThumb() {
  const c = document.createElement('canvas'); c.width = 32; c.height = 18;
  const g = c.getContext('2d'); g.drawImage(video, 0, 0, 32, 18);
  const d = g.getImageData(0, 0, 32, 18).data, out = [];
  for (let i = 0; i < d.length; i += 4) out.push(Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]));
  return out;
}
const videoReady = () => video.readyState >= 2 && video.videoWidth > 0;

// ---------- process 3: AI-initiated capture ----------
async function tick() {
  if (analyzing || phase !== 'idle' || !videoReady()) return;
  analyzing = true;
  const transcript = recentSpeech();
  const body = {
    frame: grabFrame(), gray: grayThumb(), gaze: { ...gaze },
    ambient_audio: ambientFeatures(transcript), speech: speechFeatures(transcript),
  };
  const snapshot = { ambient: body.ambient_audio, timestamp: Date.now(), location: currentLocation() };
  try {
    const r = await api('/api/analyze', body);
    if (r.busy) return;
    lastDetections = r.detected_objects; drawOverlay(); renderSignals(r);
    if (r.photoId && phase === 'idle') {
      // tool_1 execute → (photo_1 + comment_invitation_1)
      pending = { photoId: r.photoId, origin: 'ai', ...snapshot };
      invite(`Interesting? (${r.interest.reasons.join('; ')})`);
    }
  } catch (e) { toast(`Analysis failed: ${e.message}`); }
  finally { analyzing = false; }
}

// ---------- process 4: human-initiated capture (ring mouse) ----------
async function manualCapture() {
  if (!videoReady()) return toast('Start the glasses first.');
  if (phase === 'saving') return;
  if (phase === 'dialogue') { cancelListen(); }
  const retakeId = phase === 'invitation' && pending?.origin === 'human' ? pending.photoId : null;
  const snapshot = { ambient: ambientFeatures(recentSpeech()), timestamp: Date.now(), location: currentLocation() };
  flash();
  const { photoId } = await api('/api/photos', { photo: grabFrame(1280), replaceId: retakeId });  // tool_1 execute
  if (pending && pending.photoId !== photoId && phase === 'invitation') api(`/api/photos/${pending.photoId}/discard`, {});
  pending = { photoId, origin: 'human', ...snapshot };
  invite(retakeId ? 'Retaken. Say something about it…' : 'Captured. Say something about it…');
}

// comment_invitation_1 → [human specify] → voice_comment_1
async function invite(title) {
  phase = 'invitation';
  const my = pending;
  showCard({ photo: `/photos/${my.photoId}.jpg?${Date.now()}`, title, text: '💬 Tell me about this moment' });
  // AI invitations fade if ignored; manual captures wait until the user speaks, retakes, or dismisses.
  const comment = await listen({ timeoutMs: my.origin === 'ai' ? 9000 : 0, onInterim: (t) => ($('#hud-interim').textContent = t) });
  if (pending !== my) return; // superseded by a retake
  if (!comment) {
    if (my.origin === 'ai') api(`/api/photos/${my.photoId}/discard`, {});
    pending = null; phase = 'idle'; fadeCard(); return;
  }
  await saveMoment(my, comment);
}

function dismiss() {
  if (phase === 'invitation' && pending) {
    const p = pending; pending = null; phase = 'idle';
    cancelListen(); api(`/api/photos/${p.photoId}/discard`, {}); fadeCard();
  } else if (phase === 'dialogue') { cancelListen(); }
}

// ---------- process 5: analyze and summarize ----------
async function saveMoment(p, voice_transcript) {
  phase = 'saving'; pending = null;
  showCard({ photo: `/photos/${p.photoId}.jpg`, title: 'Saving moment…', text: `“${voice_transcript}”` });
  try {
    const r = await api('/api/moments', {
      photoId: p.photoId, voice_transcript, ambient_audio: p.ambient, location: p.location, timestamp: p.timestamp, origin: p.origin,
    });
    renderMoments();
    await dialogue(r.record, r.moment_summary, r.question);
  } catch (e) {
    toast(`Could not save moment: ${e.message}`); fadeCard(); phase = 'idle';
  }
}

// ---------- process 6: enrich through dialogue (max 2 questions; stops on silence) ----------
async function dialogue(record, summary, question) {
  phase = 'dialogue';
  while (question) {
    showCard({ photo: record.photo, title: `Saved · ${clip(summary, 70)}`, text: `❓ ${question}` });
    const answer = await listen({ timeoutMs: 20000, onInterim: (t) => ($('#hud-interim').textContent = t) });
    if (!answer) break; // user stopped responding
    showCard({ photo: record.photo, title: 'Updating moment…', text: `“${answer}”` });
    try {
      const r = await api(`/api/moments/${record.id}/answer`, { answer });
      summary = r.moment_summary; question = r.question; record = r.record;
      renderMoments();
    } catch (e) { toast(`Could not update moment: ${e.message}`); break; }
  }
  showCard({ photo: record.photo, title: 'Moment saved', text: clip(summary, 140) });
  setTimeout(() => { if (phase === 'dialogue') { phase = 'idle'; fadeCard(); } }, 5000);
}

// ---------- HUD rendering ----------
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
function showCard({ photo, title, text }) {
  const c = $('#hud-card');
  clearTimeout(showCard.t);
  c.classList.remove('hidden', 'fading');
  $('#hud-photo').src = photo || ''; $('#hud-title').textContent = title || ''; $('#hud-text').textContent = text || ''; $('#hud-interim').textContent = '';
}
function fadeCard() {
  const c = $('#hud-card'); c.classList.add('fading');
  showCard.t = setTimeout(() => c.classList.add('hidden'), 900);
}
function flash() {
  const f = $('#fov'); f.style.outline = '3px solid #fff'; setTimeout(() => (f.style.outline = ''), 150);
}
function hudStatus() {
  const lvl = Math.min(1, level() * 12);
  $('#hud-status').textContent = `● REC  ${analyzing ? 'analysing…' : phase === 'idle' ? ($('#auto').checked ? 'watching' : 'manual only') : phase}  🎙${'|'.repeat(Math.round(lvl * 8)).padEnd(8, '·')}`;
}

function drawOverlay() {
  const cv = $('#overlay'), r = cv.getBoundingClientRect();
  cv.width = r.width; cv.height = r.height;
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
  if (!$('#show-boxes').checked) return;
  g.font = '12px system-ui'; g.lineWidth = 1.5;
  for (const o of lastDetections) {
    const x = o.box.x * cv.width, y = o.box.y * cv.height, w = o.box.w * cv.width, h = o.box.h * cv.height;
    g.strokeStyle = 'rgba(126,240,194,.8)'; g.strokeRect(x, y, w, h);
    g.fillStyle = 'rgba(10,20,18,.6)'; g.fillRect(x, y - 16, g.measureText(o.label).width + 8, 16);
    g.fillStyle = '#d9fff1'; g.fillText(o.label, x + 4, y - 4);
  }
}

function renderSignals(r) {
  const chips = (a) => (a.length ? a.map((x) => `<span class="chip static">${esc(x)}</span>`).join(' ') : '<span class="muted">none</span>');
  $('#signals').innerHTML = `
    <div class="signal"><b>detected_objects · model_1</b>${chips([...new Set(r.detected_objects.map((o) => o.label))])}</div>
    <div class="signal"><b>speech_emotion · model_2</b>${esc(r.speech_emotion)}</div>
    <div class="signal"><b>audio_types · model_3</b>${chips(r.audio_types)}</div>
    <div class="signal"><b>scene_transition · tool_3</b>${r.scene_transition ? 'yes' : 'no'} <span class="muted">(Δ ${r.difference})</span>
      <div class="bar"><i style="width:${Math.min(100, r.difference * 100 / 0.3)}%"></i></div></div>
    <div class="signal"><b>interest · tool_1</b>${r.interest.interesting ? '<b style="color:var(--good)">capture</b>' : r.interest.cooldown ? 'cool-down' : 'not now'} · score ${r.interest.score}
      <div class="bar"><i style="width:${Math.min(100, r.interest.score * 25)}%"></i></div><span class="muted">${esc(r.interest.reasons.join('; '))}</span></div>`;
}
