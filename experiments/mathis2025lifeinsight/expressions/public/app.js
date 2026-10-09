// System X — one process:
// (snapshot_1 + system_prompt_1) -> [human specify] -> + spoken_question_1
// -> [tool_1 translate] -> question_1 -> [tool_2 modify] -> snapshot_2
// -> [model generate]~ -> answer_1 -> [tool_3 translate] -> spoken_answer_1
import { canTranscribe, canSpeak, transcribe, prepareSnapshot, speak, stopSpeaking } from './tools.js';

const $ = (id) => document.getElementById(id);
const els = {
  video: $('video'), snapshotImg: $('snapshot'), placeholder: $('placeholder'),
  cameraBtn: $('cameraBtn'), captureBtn: $('captureBtn'), liveBtn: $('liveBtn'), fileInput: $('fileInput'),
  snapInfo: $('snapInfo'), askBtn: $('askBtn'), askHelp: $('askHelp'), typedForm: $('typedForm'), typedInput: $('typedInput'),
  status: $('status'), question: $('question'), answer: $('answer'),
  replayBtn: $('replayBtn'), stopBtn: $('stopBtn'), regenBtn: $('regenBtn'),
  systemPrompt: $('systemPrompt'), resetPrompt: $('resetPrompt'), history: $('history'),
};

const state = {
  snapshot: null,      // snapshot_1 (data URL)
  frozen: false,       // true when snapshot_1 was captured/uploaded by the user (not auto-captured from live video)
  systemPrompt: '',    // system_prompt_1
  question: '',        // question_1
  snapshot2: null,     // snapshot_2 (data URL, sent to the model)
  answer: '',          // answer_1
  busy: false,
  rounds: [],          // earlier rounds {snapshot2, question, answer}
  defaultSystemPrompt: '',
};

// ---------- status ----------
function setStatus(text, kind = '') {
  els.status.textContent = text;
  els.status.className = `status ${kind}`;
}

// ---------- system_prompt_1 ----------
async function initSystemPrompt() {
  const res = await fetch('/api/config');
  const { defaultSystemPrompt } = await res.json();
  state.defaultSystemPrompt = defaultSystemPrompt;
  state.systemPrompt = localStorage.getItem('systemx.systemPrompt') || defaultSystemPrompt;
  els.systemPrompt.value = state.systemPrompt;
}
els.systemPrompt.addEventListener('input', () => {
  state.systemPrompt = els.systemPrompt.value;
  localStorage.setItem('systemx.systemPrompt', state.systemPrompt);
});
els.resetPrompt.addEventListener('click', () => {
  state.systemPrompt = els.systemPrompt.value = state.defaultSystemPrompt;
  localStorage.removeItem('systemx.systemPrompt');
});

// ---------- snapshot_1 ----------
let stream = null;
async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    els.video.srcObject = stream;
    els.cameraBtn.textContent = 'Stop camera';
    els.captureBtn.disabled = false;
    showLive();
  } catch (e) {
    setStatus(`Camera unavailable: ${e.message}. You can upload a picture instead.`, 'error');
  }
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  els.video.srcObject = null;
  els.cameraBtn.textContent = 'Start camera';
  els.captureBtn.disabled = true;
  if (!state.frozen) els.placeholder.hidden = false;
}
function grabFrame() {
  const v = els.video;
  if (!stream || !v.videoWidth) return null;
  const c = document.createElement('canvas');
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  return c.toDataURL('image/png');
}
function showSnapshot(dataUrl, info) {
  state.snapshot = dataUrl;
  state.frozen = true;
  els.snapshotImg.src = dataUrl;
  els.snapshotImg.hidden = false;
  els.video.hidden = true;
  els.placeholder.hidden = true;
  els.liveBtn.hidden = !stream;
  els.snapInfo.textContent = info;
}
function showLive() {
  state.frozen = false;
  state.snapshot = null;
  els.snapshotImg.hidden = true;
  els.video.hidden = false;
  els.placeholder.hidden = true;
  els.liveBtn.hidden = true;
  els.snapInfo.textContent = 'Live: a snapshot is taken when you press Ask.';
}
els.cameraBtn.addEventListener('click', () => (stream ? stopCamera() : startCamera()));
els.captureBtn.addEventListener('click', () => {
  const frame = grabFrame();
  if (frame) showSnapshot(frame, 'Snapshot frozen. Questions will be about this picture.');
});
els.liveBtn.addEventListener('click', showLive);
els.fileInput.addEventListener('change', () => {
  const file = els.fileInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => showSnapshot(reader.result, `Uploaded: ${file.name}`);
  reader.readAsDataURL(file);
  els.fileInput.value = '';
});

/** Ensure snapshot_1 exists: use the frozen one, else grab the live frame. */
function currentSnapshot() {
  if (state.frozen && state.snapshot) return state.snapshot;
  const frame = grabFrame();
  if (frame) state.snapshot = frame;
  return frame;
}

// ---------- [human specify] + [tool_1 translate] ----------
let recording = null;

async function beginAsk() {
  if (state.busy || recording) return;
  if (!currentSnapshot()) {
    setStatus('No snapshot: start the camera or upload a picture first.', 'error');
    speak('No picture yet. Start the camera or upload a picture first.');
    return;
  }
  stopSpeaking();
  els.askBtn.classList.add('recording');
  els.askBtn.textContent = 'Listening… release to send';
  setStatus('Listening…', 'busy');
  els.question.textContent = '…';
  els.question.classList.remove('muted');
  try {
    recording = transcribe({ onPartial: (t) => (els.question.textContent = t || '…') });
  } catch (e) {
    endRecordingUi();
    setStatus(`Microphone error: ${e.message}`, 'error');
  }
}

async function endAsk() {
  if (!recording) return;
  const r = recording;
  recording = null;
  r.stop();
  endRecordingUi();
  setStatus('Transcribing…', 'busy');
  let text = '';
  try {
    text = await r.done;
  } catch (e) {
    setStatus(e.message, 'error');
    return;
  }
  if (!text) {
    els.question.textContent = '—';
    setStatus('Did not catch a question. Hold the button while you speak.', 'error');
    return;
  }
  await runPipeline(text);
}

function endRecordingUi() {
  els.askBtn.classList.remove('recording');
  els.askBtn.textContent = 'Hold to ask';
}

// Pointer (mouse / touch) and keyboard (Space) hold-to-talk.
els.askBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); els.askBtn.setPointerCapture(e.pointerId); beginAsk(); });
els.askBtn.addEventListener('pointerup', endAsk);
els.askBtn.addEventListener('pointercancel', endAsk);
const isTyping = (t) => t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement;
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat && !isTyping(e.target) && canTranscribe) { e.preventDefault(); beginAsk(); }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !isTyping(e.target)) { e.preventDefault(); endAsk(); }
});

// Fallback when the browser has no SpeechRecognition: question_1 typed directly.
els.typedForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = els.typedInput.value.trim();
  if (!text || state.busy) return;
  if (!currentSnapshot()) return setStatus('No snapshot: start the camera or upload a picture first.', 'error');
  els.typedInput.value = '';
  await runPipeline(text);
});

// ---------- [tool_2 modify] -> [model generate]~ -> [tool_3 translate] ----------
async function runPipeline(questionText) {
  state.question = questionText;
  els.question.textContent = questionText;
  els.question.classList.remove('muted');
  try {
    const prepared = await prepareSnapshot(state.snapshot);            // tool_2 modify
    state.snapshot2 = prepared.dataUrl;
    await generate();
  } catch (e) {
    setStatus(`Error: ${e.message}`, 'error');
  }
}

async function generate() {
  setBusy(true);
  setStatus('Looking at the picture…', 'busy');
  els.answer.textContent = 'Thinking…';
  els.answer.classList.add('muted');
  try {
    const res = await fetch('/api/answer', {                            // model generate
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snapshot: state.snapshot2, systemPrompt: state.systemPrompt, question: state.question }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    state.answer = body.answer;
    els.answer.textContent = state.answer;
    els.answer.classList.remove('muted');
    addRound({ snapshot2: state.snapshot2, question: state.question, answer: state.answer });
    setStatus(canSpeak ? 'Speaking answer…' : 'Done.');
    setBusy(false);
    await speakAnswer(state.answer);                                     // tool_3 translate
    setStatus('Ready.');
  } catch (e) {
    els.answer.textContent = '—';
    setStatus(`Could not get an answer: ${e.message}`, 'error');
    speak('Sorry, I could not get an answer.');
    setBusy(false);
  }
}

async function speakAnswer(text) {
  els.stopBtn.disabled = !canSpeak;
  await speak(text);
  els.stopBtn.disabled = true;
}

function setBusy(b) {
  state.busy = b;
  els.askBtn.disabled = b;
  els.regenBtn.disabled = b || !state.snapshot2;
  els.replayBtn.disabled = b || !state.answer || !canSpeak;
}

els.replayBtn.addEventListener('click', () => speakAnswer(state.answer));
els.stopBtn.addEventListener('click', () => { stopSpeaking(); els.stopBtn.disabled = true; setStatus('Ready.'); });
els.regenBtn.addEventListener('click', () => { if (!state.busy) generate(); });

// ---------- history of rounds ----------
function addRound(round) {
  state.rounds.push(round);
  const li = document.createElement('li');
  const img = document.createElement('img');
  img.src = round.snapshot2;
  img.alt = 'Snapshot for this question';
  const div = document.createElement('div');
  const q = document.createElement('div');
  q.className = 'q';
  q.textContent = round.question;
  const a = document.createElement('div');
  a.textContent = round.answer;
  const replay = document.createElement('button');
  replay.type = 'button';
  replay.textContent = 'Replay';
  replay.addEventListener('click', () => speakAnswer(round.answer));
  div.append(q, a, replay);
  li.append(img, div);
  els.history.prepend(li);
}

// ---------- init ----------
if (!canTranscribe) {
  els.typedForm.hidden = false;
  els.askBtn.hidden = true;
  els.askHelp.textContent = 'This browser has no speech recognition (try Chrome, Edge or Safari). Type your question instead.';
}
if (!canSpeak) els.replayBtn.title = 'Speech synthesis not supported in this browser';
initSystemPrompt().catch((e) => setStatus(`Could not load config: ${e.message}`, 'error'));
