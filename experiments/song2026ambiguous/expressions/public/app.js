// Story Room front end. State names follow the design:
//   room (room_1), selection -> images (images_1*), composite (composite_image_1), stories (stories_1*)
const $app = document.getElementById('app');
const MIN = 2, MAX = 6;

const state = {
  room: null,          // room_1
  library: [],         // pictures available to select from
  picking: [],         // in-progress [human select], committed into room.selectedImageIds
  step: 'select',
  composing: false,
  composeError: null,
  viewing: null,       // composite version currently shown
  rec: null,           // active recorder
};

const api = async (url, opts = {}) => {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
};
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const imgById = id => state.library.find(i => i.id === id);
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500);
}

// ---------------------------------------------------------------- routing
window.addEventListener('hashchange', route);
route();

async function route() {
  stopRecording(true);
  const m = location.hash.match(/^#\/room\/(room_[a-f0-9]+)/);
  if (!m) { state.room = null; document.getElementById('room-title').textContent = ''; return renderHome(); }
  try {
    [state.room, state.library] = await Promise.all([api(`/api/rooms/${m[1]}`), api('/api/images')]);
  } catch (e) { $app.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  document.getElementById('room-title').textContent = `· ${state.room.name}`;
  state.picking = [...state.room.selectedImageIds];
  state.step = state.room.compositeImage ? 'tell' : state.room.selectedImageIds.length ? 'scene' : 'select';
  state.viewing = null;
  render();
}

// ---------------------------------------------------------------- home: create / open room_1
async function renderHome() {
  const rooms = await api('/api/rooms').catch(() => []);
  $app.innerHTML = `
  <div class="cols">
    <form class="panel" id="new-room">
      <h2>Open a new story room</h2>
      <p class="hint">A room is where your group picks pictures, gets a scene, and tells stories about it.</p>
      <label>Room name</label><input name="name" placeholder="Tuesday story circle" required>
      <label>Theme <small>(optional)</small></label><input name="theme" placeholder="a birthday adventure">
      <label>Storytellers <small>(comma separated)</small></label><input name="participants" placeholder="Mia, Sam, Grandpa">
      <div class="actions"><button>Create room</button></div>
    </form>
    <div class="panel">
      <h2>Rooms</h2>
      ${rooms.length ? `<ul class="room-list">${rooms.map(r => `
        <li><a href="#/room/${r.id}"><span><b>${esc(r.name)}</b> <small>${esc(r.theme)}</small></span>
        <small>${r.stories} ${r.stories === 1 ? 'story' : 'stories'}</small></a></li>`).join('')}</ul>`
        : '<p class="hint">No rooms yet.</p>'}
    </div>
  </div>`;
  document.getElementById('new-room').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const room = await api('/api/rooms', json('POST', {
      name: f.get('name'), theme: f.get('theme'),
      participants: String(f.get('participants')).split(','),
    }));
    location.hash = `#/room/${room.id}`;
  };
}

// ---------------------------------------------------------------- room view
function render() {
  const r = state.room;
  const can = { select: !r.stories.length, scene: r.selectedImageIds.length >= MIN, tell: !!r.compositeImage };
  const done = { select: r.selectedImageIds.length >= MIN, scene: !!r.compositeImage, tell: r.stories.length > 0 };
  const steps = [['select', '1 · Pick pictures'], ['scene', '2 · Scene'], ['tell', '3 · Tell stories']];
  $app.innerHTML = `<nav class="steps">${steps.map(([k, l]) =>
    `<button data-step="${k}" class="${state.step === k ? 'active' : ''} ${done[k] ? 'done' : ''}" ${can[k] ? '' : 'disabled'}>${l}</button>`).join('')}</nav>
    <section id="step"></section>`;
  $app.querySelectorAll('[data-step]').forEach(b => (b.onclick = () => { stopRecording(true); state.step = b.dataset.step; render(); }));
  ({ select: renderSelect, scene: renderScene, tell: renderStories })[state.step]($app.querySelector('#step'));
}

// ---------------------------------------------------------------- [human select]
function renderSelect(el) {
  el.innerHTML = `
    <h2>Pick ${MIN}–${MAX} pictures</h2>
    <p class="hint">Tap pictures to add them to your scene. ${state.room.theme ? `Theme: <b>${esc(state.room.theme)}</b>` : ''}</p>
    <div class="gallery">
      ${state.library.map(img => {
        const order = state.picking.indexOf(img.id);
        return `<div class="card ${order >= 0 ? 'selected' : ''}" data-id="${img.id}" data-order="${order + 1}" role="button" aria-pressed="${order >= 0}">
          <img src="${esc(img.src)}" alt=""><span>${esc(img.title)}</span></div>`;
      }).join('')}
      <label class="card upload">＋<span>Add your own picture</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
    </div>
    <div class="tray">
      <div class="chips">${state.picking.map(id => imgById(id)).filter(Boolean).map(i => `<span class="chip"><img src="${esc(i.src)}" alt="">${esc(i.title)}</span>`).join('') || '<span class="hint" style="margin:0">Nothing picked yet</span>'}</div>
      <span>${state.picking.length}/${MAX}</span>
      <button id="use" ${state.picking.length < MIN ? 'disabled' : ''}>Make a scene →</button>
    </div>`;
  el.querySelectorAll('.card[data-id]').forEach(c => (c.onclick = () => {
    const id = c.dataset.id, i = state.picking.indexOf(id);
    if (i >= 0) state.picking.splice(i, 1);
    else if (state.picking.length >= MAX) return toast(`At most ${MAX} pictures`);
    else state.picking.push(id);
    renderSelect(el);
  }));
  el.querySelector('input[type=file]').onchange = e => uploadPicture(e.target.files[0], el);
  el.querySelector('#use').onclick = async () => {
    const same = state.picking.join() === state.room.selectedImageIds.join();
    if (!same) state.room = await api(`/api/rooms/${state.room.id}/images`, json('PUT', { imageIds: state.picking })).catch(e => (toast(e.message), state.room));
    state.step = 'scene';
    render();
  };
}

async function uploadPicture(file, el) {
  if (!file) return;
  const title = prompt('What is in this picture?', file.name.replace(/\.[^.]+$/, '')) || 'My picture';
  const dims = await new Promise(res => {
    const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([200, 200]);
    im.src = URL.createObjectURL(file);
  });
  try {
    const img = await api('/api/images', { method: 'POST', body: file,
      headers: { 'Content-Type': file.type, 'x-title': encodeURIComponent(title), 'x-width': dims[0], 'x-height': dims[1] } });
    state.library.push(img);
    if (state.picking.length < MAX) state.picking.push(img.id);
    renderSelect(el);
  } catch (e) { toast(e.message); }
}

// ---------------------------------------------------------------- [model compose]~ with human review
function currentVersions() {
  const sel = state.room.selectedImageIds.join();
  return state.room.compositeVersions.filter(v => v.imageIds.join() === sel).slice().reverse();
}

async function compose() {
  state.composing = true; state.composeError = null; render();
  try {
    state.room = await api(`/api/rooms/${state.room.id}/compose`, { method: 'POST' });
    state.viewing = currentVersions()[0]?.id;
  } catch (e) { state.composeError = e.message; }
  state.composing = false;
  if (state.step === 'scene') render();
}

function renderScene(el) {
  const versions = currentVersions();
  if (!versions.length && !state.composing && !state.composeError) { compose(); return; }
  const locked = state.room.stories.length > 0;
  const v = versions.find(x => x.id === state.viewing) || versions.find(x => x.id === state.room.compositeImage) || versions[0];
  const picked = state.room.selectedImageIds.map(imgById).filter(Boolean);
  el.innerHTML = `
    <h2>Your scene</h2>
    <p class="hint">Made from: ${picked.map(i => esc(i.title)).join(', ')}. Not quite right? Ask for another one, then choose the scene you want to tell stories about.</p>
    <div class="scene">
      <div>
        ${state.composing ? `<div class="loading"><div><div class="spinner"></div>Putting your pictures together…<br><small>this can take a minute</small></div></div>`
          : v ? `<img class="scene-img" src="${esc(v.src)}" alt="${esc(v.caption)}">
                 <div class="scene-meta"><h3>${esc(v.title)}</h3><p>${esc(v.caption)}</p></div>`
          : `<div class="loading"><div class="error">${esc(state.composeError)}</div></div>`}
        ${state.composeError && v ? `<p class="error">${esc(state.composeError)}</p>` : ''}
        <div class="actions">
          ${v && !locked ? `<button id="accept" ${state.composing ? 'disabled' : ''}>${state.room.compositeImage === v.id ? 'Tell stories →' : 'Use this scene →'}</button>` : ''}
          ${!locked ? `<button class="secondary" id="again" ${state.composing ? 'disabled' : ''}>↻ Make another scene</button>` : ''}
          ${!locked ? `<button class="secondary" id="back">← Change pictures</button>` : ''}
          ${locked ? `<button id="go-tell">Tell stories →</button>` : ''}
        </div>
      </div>
      <div class="versions">
        ${versions.length > 1 ? '<b>All tries</b>' : ''}
        ${versions.length > 1 ? versions.map(x => `<div class="version ${v && x.id === v.id ? 'viewing' : ''}" data-v="${x.id}">
          <img src="${esc(x.src)}" alt="">${x.id === state.room.compositeImage ? '<div class="tag">✓ chosen scene</div>' : ''}</div>`).join('') : ''}
      </div>
    </div>`;
  el.querySelectorAll('[data-v]').forEach(d => (d.onclick = () => { state.viewing = d.dataset.v; renderScene(el); }));
  el.querySelector('#again')?.addEventListener('click', compose);
  el.querySelector('#back')?.addEventListener('click', () => { state.step = 'select'; render(); });
  el.querySelector('#go-tell')?.addEventListener('click', () => { state.step = 'tell'; render(); });
  el.querySelector('#accept')?.addEventListener('click', async () => {
    try {
      state.room = await api(`/api/rooms/${state.room.id}/composite/accept`, json('POST', { versionId: v.id }));
      state.step = 'tell'; render();
    } catch (e) { toast(e.message); }
  });
}

// ---------------------------------------------------------------- [human generate] stories_1*
function renderStories(el) {
  const r = state.room;
  const comp = r.compositeVersions.find(c => c.id === r.compositeImage);
  el.innerHTML = `
    <div class="tell">
      <div>
        <img class="scene-img" src="${esc(comp.src)}" alt="${esc(comp.caption)}">
        <div class="scene-meta"><h3>${esc(comp.title)}</h3><p>${esc(comp.caption)}</p></div>
      </div>
      <div class="panel">
        <div class="recorder">
          <h2>Tell a story</h2>
          <p class="hint">Look at the scene and tell what happens. Press the button to record.</p>
          <label for="teller" style="text-align:left">Who is telling?</label>
          <input id="teller" list="tellers" placeholder="Your name" value="${esc(state.lastTeller || r.participants[0] || '')}">
          <datalist id="tellers">${r.participants.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
          <button class="rec-btn" id="rec" aria-label="Record">🎙</button>
          <div class="timer" id="timer">0:00</div>
          <div class="meter"><div id="level"></div></div>
        </div>
        <h3>Stories (${r.stories.length})</h3>
        <ul class="stories">${r.stories.slice().reverse().map(s => `
          <li><span><b>${esc(s.teller)}</b> <small>${fmt(s.durationSec)} · ${new Date(s.createdAt).toLocaleString()}</small></span>
          <button class="del" data-del="${s.id}" title="Remove">✕</button>
          <audio controls preload="none" src="${esc(s.src)}"></audio></li>`).join('') || '<li class="hint">No stories yet — be the first!</li>'}</ul>
      </div>
    </div>`;
  el.querySelector('#rec').onclick = () => (state.rec ? stopRecording() : startRecording(el));
  el.querySelectorAll('[data-del]').forEach(b => (b.onclick = async () => {
    if (!confirm('Remove this story?')) return;
    state.room = await api(`/api/rooms/${r.id}/stories/${b.dataset.del}`, { method: 'DELETE' });
    render();
  }));
}

const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function startRecording(el) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { return toast('Microphone not available'); }
  const mime = ['audio/webm', 'audio/ogg', 'audio/mp4'].find(t => window.MediaRecorder?.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  const started = Date.now();
  const ctx = new AudioContext(); const analyser = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const teller = el.querySelector('#teller').value.trim() || 'Someone';
  state.lastTeller = teller;
  const rec = state.rec = { recorder, stream, ctx, discard: false };
  rec.tick = setInterval(() => {
    el.querySelector('#timer').textContent = fmt((Date.now() - started) / 1000);
    analyser.getByteTimeDomainData(buf);
    const peak = Math.max(...buf.map(v => Math.abs(v - 128))) / 128;
    el.querySelector('#level').style.width = `${Math.min(100, peak * 180)}%`;
  }, 100);
  el.querySelector('#rec').classList.add('recording'); el.querySelector('#rec').textContent = '■';
  recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  recorder.onstop = async () => {
    clearInterval(rec.tick); stream.getTracks().forEach(t => t.stop()); ctx.close();
    state.rec = null;
    if (rec.discard || !chunks.length) return;
    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    try {
      state.room = await api(`/api/rooms/${state.room.id}/stories`, { method: 'POST', body: blob,
        headers: { 'Content-Type': blob.type, 'x-teller': encodeURIComponent(teller), 'x-duration': (Date.now() - started) / 1000 } });
      toast('Story saved');
    } catch (e) { toast(e.message); }
    if (state.step === 'tell') render();
  };
  recorder.start(250);
}

function stopRecording(discard = false) {
  if (!state.rec) return;
  state.rec.discard = discard;
  state.rec.recorder.stop();
}
