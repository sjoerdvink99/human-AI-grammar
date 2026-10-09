import { recordingSupported, startRecording } from './recorder.js';
import { transcriptionSupported, startTranscription } from './transcribe.js';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'systemx.currentArtwork';

// Application state, named after the design's identifiers.
const state = {
  artwork: null,                     // server record: artwork_photo, title, descriptive_description, creative_description, questions, audio_recording, transcript
  description_style: 'descriptive',  // description_style_1 (selection categorical); descriptive by default
  recording: null,                   // active recorder + transcriber while recording_request_1 is on
  pollTimer: null,
};

// ---------- API ----------
async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = reject;
  r.readAsDataURL(blob);
});

// Downscale photos so uploads stay small; always produces JPEG (handles HEIC from iOS too).
async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not read that image'));
      i.src = url;
    });
    const max = 1600;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function announce(msg) {
  $('announcer').textContent = '';
  setTimeout(() => ($('announcer').textContent = msg), 50);
}

// ---------- Process 1: Generate artwork descriptions ----------
async function onPhotoChosen(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    showArtworkView();
    $('photo').src = URL.createObjectURL(file);
    setLoading('Uploading photo…');
    const image = await preparePhoto(file);
    const artwork = await api('/api/artworks', { method: 'POST', body: JSON.stringify({ image, mime: 'image/jpeg' }) });
    state.description_style = 'descriptive';
    setArtwork(artwork);
    announce('Photo uploaded. Looking at the artwork, this may take a moment.');
  } catch (err) {
    setLoading(null);
    showError(err.message);
  }
}

async function regenerate() {
  // Loop back to Process 1 from artwork_photo_1.
  try {
    setArtwork(await api(`/api/artworks/${state.artwork.id}/generate`, { method: 'POST' }));
    announce('Describing the artwork again.');
  } catch (err) { showError(err.message); }
}

// ---------- Process 2: Switch description style (no model request) ----------
function setDescriptionStyle(style, { focus = false } = {}) {
  state.description_style = style;
  renderDescription();
  if (focus) $(`style-${style}`).focus();
}

function onStyleKey(e) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  setDescriptionStyle(state.description_style === 'descriptive' ? 'creative' : 'descriptive', { focus: true });
}

// ---------- Process 3: Record artwork explanation ----------
async function toggleRecording() {
  if (state.recording) return stopRecordingAndTranscribe();
  // recording_request_1: the family member's tap to start recording.
  try {
    const recorder = await startRecording(); // human_2 generate: the child speaks
    $('live-transcript').textContent = '';
    const transcriber = startTranscription({ onUpdate: (t) => ($('live-transcript').textContent = t) }); // tool translate
    const started = Date.now();
    const timer = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      $('record-timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 500);
    state.recording = { recorder, transcriber, timer };
    $('record-timer').textContent = '0:00';
    renderRecording();
    announce('Recording started.');
  } catch (err) {
    showError(err.name === 'NotAllowedError' ? 'Microphone access was denied. Allow microphone access to record.' : err.message);
  }
}

async function stopRecordingAndTranscribe() {
  const { recorder, transcriber, timer } = state.recording;
  clearInterval(timer);
  $('record-btn').disabled = true;
  $('record-label').textContent = 'Saving…';
  try {
    const [audio, transcript] = await Promise.all([recorder.stop(), transcriber.stop()]);
    state.recording = null;
    const artwork = await api(`/api/artworks/${state.artwork.id}/recording`, {
      method: 'POST',
      body: JSON.stringify({ audio: await blobToDataUrl(audio), mime: audio.type, transcript }),
    });
    setArtwork(artwork);
    announce(transcript ? 'Recording saved and transcribed.' : 'Recording saved, but no speech was recognized.');
  } catch (err) {
    state.recording = null;
    showError(err.message);
  } finally {
    $('record-btn').disabled = false;
    renderRecording();
  }
}

// ---------- Process 4: Update descriptions with child context ----------
async function useRecording() {
  // use_recording_1 -> [model modify]~
  try {
    setArtwork(await api(`/api/artworks/${state.artwork.id}/update`, { method: 'POST' }));
    announce('Updating the descriptions with your child\'s explanation. This may take a moment.');
  } catch (err) { showError(err.message); }
}

// ---------- Rendering ----------
function setArtwork(artwork) {
  const wasBusy = state.artwork && isBusy(state.artwork);
  state.artwork = artwork;
  localStorage.setItem(STORAGE_KEY, artwork.id);
  render();
  if (isBusy(artwork)) schedulePoll();
  else if (wasBusy && artwork.status === 'ready' && !artwork.error) {
    announce(`Done. ${artwork.title}. ${state.description_style === 'descriptive' ? 'Descriptive' : 'Creative'} description is ready.`);
    $('title').focus();
  }
}

const isBusy = (a) => a.status === 'generating' || a.status === 'updating';

function schedulePoll() {
  clearTimeout(state.pollTimer);
  state.pollTimer = setTimeout(async () => {
    try { setArtwork(await api(`/api/artworks/${state.artwork.id}`)); }
    catch (err) { showError(err.message); }
  }, 1500);
}

function showArtworkView() {
  $('start-view').hidden = true;
  $('artwork-view').hidden = false;
  $('error').hidden = true;
}

function setLoading(text) {
  $('loading').hidden = !text;
  if (text) $('loading-text').textContent = text;
}

function showError(msg) {
  $('error').textContent = msg;
  $('error').hidden = !msg;
}

function render() {
  const a = state.artwork;
  showArtworkView();
  $('photo').src = a.photo_url;
  $('photo').alt = a.title ? `Photo of the artwork “${a.title}”` : 'Photo of the artwork';

  const busy = isBusy(a);
  setLoading(busy ? (a.status === 'updating' ? 'Adding your child\'s explanation…' : 'Looking at the artwork…') : null);
  showError(a.error || '');

  const hasResults = a.version > 0;
  $('results').hidden = !hasResults;
  if (!hasResults) return;

  $('title').textContent = a.title;
  $('context-badge').hidden = !a.based_on_transcript;
  renderDescription();
  $('questions').replaceChildren(...a.questions.map((q) => Object.assign(document.createElement('li'), { textContent: q })));

  $('regenerate-btn').disabled = busy;
  renderRecording();
}

function renderDescription() {
  const a = state.artwork;
  const style = state.description_style;
  for (const s of ['descriptive', 'creative']) {
    const btn = $(`style-${s}`);
    btn.setAttribute('aria-checked', String(s === style));
    btn.tabIndex = s === style ? 0 : -1;
  }
  $('description-heading').textContent = style === 'descriptive' ? 'Descriptive description' : 'Creative description';
  $('description').textContent = style === 'descriptive' ? a.descriptive_description : a.creative_description;
}

function renderRecording() {
  const a = state.artwork;
  const rec = !!state.recording;
  const busy = isBusy(a);
  $('record-btn').setAttribute('aria-pressed', String(rec));
  $('record-label').textContent = rec ? 'Stop recording' : a.audio_recording ? 'Record again' : 'Start recording';
  $('record-btn').disabled = busy && !rec;
  $('record-timer').hidden = !rec;
  $('live-transcript').hidden = !rec || !transcriptionSupported();

  const hasRecording = !!a.audio_recording && !rec;
  $('recording-result').hidden = !hasRecording;
  if (hasRecording) {
    const src = `${a.audio_url}?t=${encodeURIComponent(a.audio_recording.recorded_at)}`;
    if ($('audio').getAttribute('src') !== src) $('audio').src = src;
    $('transcript').textContent = a.transcript || 'No speech was recognized in this recording. Try recording again closer to the microphone.';
    $('use-recording-btn').disabled = busy || !a.transcript;
  }
}

async function restore() {
  const id = localStorage.getItem(STORAGE_KEY);
  if (!id) return;
  try { setArtwork(await api(`/api/artworks/${id}`)); }
  catch { localStorage.removeItem(STORAGE_KEY); }
}

function newArtwork() {
  clearTimeout(state.pollTimer);
  localStorage.removeItem(STORAGE_KEY);
  state.artwork = null;
  state.description_style = 'descriptive';
  $('artwork-view').hidden = true;
  $('start-view').hidden = false;
  $('start-heading').focus?.();
}

function init() {
  $('camera-input').addEventListener('change', onPhotoChosen);
  $('library-input').addEventListener('change', onPhotoChosen);
  for (const s of ['descriptive', 'creative']) {
    $(`style-${s}`).addEventListener('click', () => setDescriptionStyle(s));
    $(`style-${s}`).addEventListener('keydown', onStyleKey);
  }
  $('record-btn').addEventListener('click', toggleRecording);
  $('use-recording-btn').addEventListener('click', useRecording);
  $('regenerate-btn').addEventListener('click', regenerate);
  $('new-btn').addEventListener('click', newArtwork);

  const notes = [];
  if (!recordingSupported()) notes.push('This browser cannot record audio.');
  if (!transcriptionSupported()) notes.push('This browser has no speech recognition, so recordings cannot be transcribed. Try Chrome or Safari.');
  if (notes.length) { $('record-unsupported').textContent = notes.join(' '); $('record-unsupported').hidden = false; }
  if (!recordingSupported()) $('record-btn').hidden = true;

  restore();
}

init();
