// System X frontend. State is named after the design's identifiers.
import { createTool1Translate, tool2Modify } from './tools.js';

const DEFAULT_R2 =
  'You are a visual assistant for a person who may be blind or have low vision. ' +
  'Answer the question about the picture directly and concisely (one to four sentences). ' +
  'Mention text, people, hazards, or spatial positions (left, right, near, far) when relevant. ' +
  'If you cannot tell from the image, say so honestly instead of guessing.';

const state = {
  r1_1: null,   // artifact visual: original image Blob
  r1_2: null,   // artifact visual: preprocessed JPEG data URL
  r2_1: localStorage.getItem('r2_1') || DEFAULT_R2, // instruction language
  r3_1: null,   // instruction audio: recorded question Blob
  r4_1: '',     // instruction language: transcript
  r5_1: '',     // artifact language: answer
  r6_1: null,   // artifact audio: spoken answer (object URL), or 'browser' when synthesized client-side
  asked: '',     // the r4_1 that the current r5_1 answers
  history: [],  // earlier rounds {thumb, r4_1, r5_1}
  busy: false,
};

const $ = id => document.getElementById(id);
const els = {
  file: $('file'), drop: $('dropzone'), r1View: $('r1-view'), hint: $('drop-hint'), cam: $('camera'),
  camBtn: $('cam-btn'), snapBtn: $('snap-btn'), r12View: $('r1_2-view'), r12Info: $('r1_2-info'),
  r2: $('r2'), r2Reset: $('r2-reset'), mic: $('mic'), micLabel: $('mic-label'),
  r3Wrap: $('r3-wrap'), r3Audio: $('r3-audio'), r4: $('r4'), askBtn: $('ask-btn'), sttNote: $('stt-note'),
  status: $('status'), r5: $('r5'), r6Audio: $('r6-audio'), actions: $('answer-actions'),
  regen: $('regen'), replay: $('replay'), autoplay: $('autoplay'), history: $('history'),
};

// ---------- r2_1: instruction ----------
els.r2.value = state.r2_1;
els.r2.addEventListener('input', () => { state.r2_1 = els.r2.value; localStorage.setItem('r2_1', state.r2_1); });
els.r2Reset.addEventListener('click', () => { els.r2.value = state.r2_1 = DEFAULT_R2; localStorage.removeItem('r2_1'); });

// ---------- r1_1: image input ----------
function setImage(blob) {
  if (!blob || !blob.type.startsWith('image/')) return setStatus('Please choose an image file.', true);
  state.r1_1 = blob; state.r1_2 = null;
  els.r1View.src = URL.createObjectURL(blob);
  els.r1View.alt = 'Your picture';
  els.r1View.hidden = false; els.hint.hidden = true; stopCamera();
  updateControls();
  setStatus('');
}
els.file.addEventListener('change', () => els.file.files[0] && setImage(els.file.files[0]));
els.drop.addEventListener('click', e => { if (e.target === els.drop || e.target === els.hint) els.file.click(); });
els.drop.addEventListener('keydown', e => { if (e.key === 'Enter') els.file.click(); });
els.drop.addEventListener('dragover', e => { e.preventDefault(); els.drop.classList.add('over'); });
els.drop.addEventListener('dragleave', () => els.drop.classList.remove('over'));
els.drop.addEventListener('drop', e => { e.preventDefault(); els.drop.classList.remove('over'); setImage(e.dataTransfer.files[0]); });
window.addEventListener('paste', e => {
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (item) setImage(item.getAsFile());
});

let camStream = null;
els.camBtn.addEventListener('click', async () => {
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    els.cam.srcObject = camStream; els.cam.hidden = false; els.r1View.hidden = true; els.hint.hidden = true;
    els.snapBtn.hidden = false;
  } catch (e) { setStatus('Camera unavailable: ' + e.message, true); }
});
els.snapBtn.addEventListener('click', () => {
  const c = document.createElement('canvas');
  c.width = els.cam.videoWidth; c.height = els.cam.videoHeight;
  c.getContext('2d').drawImage(els.cam, 0, 0);
  c.toBlob(b => setImage(b), 'image/jpeg', 0.92);
});
function stopCamera() {
  camStream?.getTracks().forEach(t => t.stop()); camStream = null;
  els.cam.hidden = true; els.snapBtn.hidden = true;
}

// ---------- [human specify] -> r3_1, [tool_1 translate] -> r4_1 ----------
const tool1 = createTool1Translate({ lang: navigator.language || 'en-US', onInterim: t => { els.r4.value = t; } });
if (!tool1) els.sttNote.hidden = false;
let recorder = null, recChunks = [];

async function humanSpecify() {
  if (state.busy || !state.r1_1) return;
  if (recorder && recorder.state === 'recording') return finishSpecify();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream); recChunks = [];
    recorder.ondataavailable = e => e.data.size && recChunks.push(e.data);
    recorder.start();
    tool1?.start();
    els.r4.value = '';
    setMic(true);
    setStatus('Listening… click again (or press Space) when you are done.');
  } catch (e) { setStatus('Microphone unavailable: ' + e.message + '. Type your question instead.', true); }
}

async function finishSpecify() {
  const stopped = new Promise(r => (recorder.onstop = r));
  recorder.stop(); recorder.stream.getTracks().forEach(t => t.stop());
  setMic(false);
  await stopped;
  state.r3_1 = new Blob(recChunks, { type: recorder.mimeType || 'audio/webm' });
  els.r3Audio.src = URL.createObjectURL(state.r3_1); els.r3Wrap.hidden = false;
  if (!tool1) { setStatus('Type the question you asked, then press Ask.'); els.r4.focus(); return; }
  setStatus('Transcribing…');
  const r4 = await tool1.stop();                     // [tool_1 translate]
  state.r4_1 = r4 || els.r4.value.trim();
  els.r4.value = state.r4_1;
  updateControls();
  if (!state.r4_1) { setStatus('I did not catch that. Try again, or type your question.', true); return; }
  ask();                                             // process continues automatically
}

function setMic(on) {
  els.mic.setAttribute('aria-pressed', String(on));
  els.micLabel.textContent = on ? 'Stop and ask' : 'Ask a question out loud';
}

els.mic.addEventListener('click', humanSpecify);
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat) return;
  const t = e.target;
  if (t.matches('input, textarea, button, select, audio, [contenteditable]')) return;
  e.preventDefault(); humanSpecify();
});
els.r4.addEventListener('input', () => { state.r4_1 = els.r4.value.trim(); updateControls(); });
els.r4.addEventListener('keydown', e => { if (e.key === 'Enter' && !els.askBtn.disabled) ask(); });
els.askBtn.addEventListener('click', ask);

// ---------- [tool_2 modify] -> r1_2, [model generate]~ -> r5_1, [tool_3 translate] -> r6_1 ----------
async function ask({ regenerate = false } = {}) {
  if (state.busy || !state.r1_1) return;
  state.r4_1 = els.r4.value.trim();
  if (!state.r4_1) return setStatus('Ask a question first.', true);
  if (!regenerate && state.r5_1) archiveRound();
  state.busy = true; updateControls(); stopPlayback();
  els.r5.textContent = ''; els.actions.hidden = true; els.r6Audio.hidden = true;
  try {
    // [tool_2 modify] r1_1 -> r1_2
    const mod = await tool2Modify(state.r1_1);
    state.r1_2 = mod.dataUrl;
    els.r12View.src = mod.dataUrl;
    els.r12Info.textContent = `${mod.original.width}×${mod.original.height} → ${mod.width}×${mod.height} JPEG, ${Math.round(mod.dataUrl.length * 0.75 / 1024)} KB`;

    // [model generate]~ r1_2 + r2_1 + r4_1 -> r5_1
    setStatus(regenerate ? 'Thinking again…' : 'Looking at the picture…');
    const res = await fetch('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ r1_2: state.r1_2, r2_1: state.r2_1, r4_1: state.r4_1 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Generation failed');
    state.r5_1 = data.r5_1;
    state.asked = state.r4_1; // question that r5_1 answers, for the history
    state.askedImage = state.r1_2;
    els.r5.textContent = state.r5_1;
    els.actions.hidden = false;
    setStatus('');

    // [tool_3 translate] r5_1 -> r6_1
    await tool3Translate();
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    state.busy = false; updateControls();
  }
}

async function tool3Translate() {
  if (state.r6_1 && state.r6_1 !== 'browser') URL.revokeObjectURL(state.r6_1);
  state.r6_1 = null;
  const res = await fetch('/api/speak', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ r5_1: state.r5_1 }),
  });
  if (res.ok) {
    state.r6_1 = URL.createObjectURL(await res.blob());
    els.r6Audio.src = state.r6_1; els.r6Audio.hidden = false;
  } else if ('speechSynthesis' in window) {
    state.r6_1 = 'browser';
  }
  if (els.autoplay.checked) playAnswer();
}

function playAnswer() {
  if (!state.r6_1) return;
  if (state.r6_1 === 'browser') {
    speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(state.r5_1));
  } else {
    els.r6Audio.currentTime = 0; els.r6Audio.play().catch(() => {});
  }
}
function stopPlayback() { els.r6Audio.pause(); if ('speechSynthesis' in window) speechSynthesis.cancel(); }

els.regen.addEventListener('click', () => ask({ regenerate: true }));
els.replay.addEventListener('click', playAnswer);

// ---------- earlier rounds ----------
function archiveRound() {
  const round = { thumb: state.askedImage, r4_1: state.asked, r5_1: state.r5_1 };
  state.history.unshift(round);
  const li = document.createElement('li');
  if (round.thumb) { const img = document.createElement('img'); img.src = round.thumb; img.alt = ''; li.append(img); }
  const q = document.createElement('span'); q.className = 'q'; q.textContent = round.r4_1;
  const a = document.createElement('p'); a.textContent = round.r5_1;
  li.append(q, a);
  els.history.prepend(li);
}

// ---------- UI helpers ----------
function setStatus(msg, isError = false) {
  els.status.textContent = msg; els.status.hidden = !msg; els.status.classList.toggle('error', isError);
}
function updateControls() {
  const ready = !!state.r1_1 && !state.busy;
  els.mic.disabled = !ready;
  if (!(recorder && recorder.state === 'recording')) {
    els.micLabel.textContent = !state.r1_1 ? 'Add a picture first' : state.busy ? 'Working…' : 'Ask a question out loud';
  }
  els.askBtn.disabled = !ready || !els.r4.value.trim();
  els.regen.disabled = state.busy;
}
updateControls();
