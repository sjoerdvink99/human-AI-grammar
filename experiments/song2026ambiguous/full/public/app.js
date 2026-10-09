// Client for the "Collaborative image storytelling" process:
// room_1 -> [human select] -> images_1* -> [model compose]~ -> composite_image_1 -> [human generate] -> stories_1*
const $ = (id) => document.getElementById(id);
const state = {
  room: null,        // room_1 (artifact record)
  member: null,      // this browser's member in the room
  viewRound: null,   // round number being viewed (null = current)
  pendingImage: null, // Blob chosen but not yet uploaded
  sigs: {},          // render signatures to avoid clobbering inputs on poll
};

// ---------------------------------------------------------------- api
async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (state.member) opts.headers['x-member'] = state.member.id;
  if (body instanceof FormData) opts.body = body;
  else if (body) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  if (data.room) setRoom(data.room);
  return data;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500);
}

// ---------------------------------------------------------------- room_1: lobby
function remember(room, member) {
  localStorage.setItem(`member:${room.id}`, JSON.stringify(member));
  location.hash = room.code;
}

$('create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const { room, member } = await api('POST', '/api/rooms', { roomName: f.get('roomName'), memberName: f.get('memberName') });
    state.member = member; remember(room, member); enterRoom();
  } catch (err) { toast(err.message); }
});

$('join-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const { room, member } = await api('POST', '/api/rooms/join', { code: f.get('code'), memberName: f.get('memberName') });
    state.member = member; remember(room, member); enterRoom();
  } catch (err) { toast(err.message); }
});

async function boot() {
  const code = location.hash.slice(1).trim();
  if (!code) return;
  const id = code.toLowerCase();
  const saved = localStorage.getItem(`member:${id}`);
  if (saved) {
    state.member = JSON.parse(saved);
    try { await api('GET', `/api/rooms/${id}`); enterRoom(); return; } catch { state.member = null; }
  }
  $('join-form').elements.code.value = code.toUpperCase();
  $('join-form').elements.memberName.focus();
}

function enterRoom() {
  $('lobby').hidden = true;
  $('room').hidden = false;
  $('room-meta').hidden = false;
  render();
  clearInterval(enterRoom.poll);
  enterRoom.poll = setInterval(() => api('GET', `/api/rooms/${state.room.id}`).catch(() => {}), 2000);
}

$('copy-link').addEventListener('click', async () => {
  const link = `${location.origin}/#${state.room.code}`;
  try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch { prompt('Share this link', link); }
});

function setRoom(room) {
  const prevCurrent = state.room && current(state.room).n;
  state.room = room;
  // follow the family into a new round
  if (prevCurrent && current(room).n !== prevCurrent && state.viewRound === prevCurrent) state.viewRound = null;
  if (!$('room').hidden) render();
}

const current = (room) => room.rounds[room.rounds.length - 1];
const viewed = () => state.room.rounds.find((r) => r.n === state.viewRound) || current(state.room);
const media = (round, file) => `/media/${state.room.id}/${round.n}/${encodeURIComponent(file)}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function changed(key, value) {
  const sig = JSON.stringify(value);
  if (state.sigs[key] === sig) return false;
  state.sigs[key] = sig; return true;
}

// ---------------------------------------------------------------- render
function render() {
  const room = state.room;
  const round = viewed();
  const isCurrent = round.n === current(room).n;
  const c = round.composite_image;

  $('room-name').textContent = room.name;
  $('room-code').textContent = room.code;
  if (changed('members', room.members)) {
    $('members').innerHTML = room.members.map((m) => `<span class="avatar${m.id === state.member.id ? ' me' : ''}" title="${esc(m.name)}">${esc(m.name.slice(0, 1).toUpperCase())}</span>`).join('');
  }

  // round history
  if (changed('rounds', [room.rounds.map((r) => [r.n, r.composite_image.status, r.composite_image.file]), round.n])) {
    $('rounds').innerHTML = room.rounds.map((r) => `
      <button class="round-tab${r.n === round.n ? ' active' : ''}" data-round="${r.n}">
        ${r.composite_image.file ? `<img src="${media(r, r.composite_image.file)}" alt="" />` : '<span class="thumb-empty"></span>'}
        Round ${r.n}${r.n === current(room).n ? ' · now' : ''}
      </button>`).join('');
  }

  // [human select] images_1*
  const mine = round.images.find((i) => i.memberId === state.member.id);
  const locked = !isCurrent || c.status === 'composing' || c.status === 'ready';
  if (changed('gallery', [round.n, round.images])) {
    $('gallery').innerHTML = round.images.length
      ? round.images.map((img) => `
        <figure class="tile${img.memberId === state.member.id ? ' mine' : ''}">
          <img src="${media(round, img.file)}" alt="${esc(img.caption || 'image from ' + img.memberName)}" />
          <figcaption><b>${esc(img.memberName)}</b>${img.caption ? `<span>${esc(img.caption)}</span>` : ''}</figcaption>
        </figure>`).join('')
      : '<p class="muted empty">No images yet. Each family member adds one.</p>';
  }
  const waiting = room.members.filter((m) => !round.images.some((i) => i.memberId === m.id)).map((m) => m.name);
  $('images-status').textContent = `${round.images.length} of ${room.members.length} members have added an image` +
    (!locked && waiting.length && round.images.length ? ` · waiting for ${waiting.join(', ')}` : '');
  $('my-image').hidden = locked;
  $('add-image').textContent = mine ? 'Replace my image' : 'Add my image';
  $('add-image').disabled = !state.pendingImage;
  $('remove-image').hidden = !mine;
  $('compose').hidden = locked;
  $('compose').disabled = round.images.length < 2;
  $('compose').title = round.images.length < 2 ? 'At least two family members need to add an image' : '';

  // [model compose]~ composite_image_1
  $('composite-panel').hidden = c.status === 'idle';
  $('composing').hidden = c.status !== 'composing';
  $('compose-error').hidden = !c.error || c.status === 'composing';
  $('compose-error').textContent = c.error ? `Combining didn't work: ${c.error}` : '';
  if (c.status === 'error' && isCurrent) $('compose').textContent = 'Try combining again';
  else $('compose').textContent = 'Combine our images';
  $('composite').hidden = !c.file;
  if (c.file && changed('composite', [round.n, c.file, c.title])) {
    $('composite-img').src = media(round, c.file);
    $('large-img').src = media(round, c.file);
    $('download-svg').href = media(round, c.file);
    $('download-svg').setAttribute('download', `${room.name} - round ${round.n}.svg`);
    $('composite-title').textContent = c.title || '';
    $('composite-desc').textContent = c.description || '';
    $('story-prompts').innerHTML = (c.storyPrompts || []).map((p) => `<li>${esc(p)}</li>`).join('');
  }
  $('recompose').hidden = !isCurrent || round.stories.length > 0 || c.status === 'composing';

  // [human generate] stories_1*
  $('stories-panel').hidden = !c.file;
  if (changed('stories', [round.n, round.stories])) {
    $('stories').innerHTML = round.stories.length
      ? round.stories.map((s) => `
        <li class="story${s.memberId === state.member.id ? ' mine' : ''}">
          <div class="story-meta"><b>${esc(s.memberName)}</b>${s.title ? ` — ${esc(s.title)}` : ''}
            <span class="muted">${new Date(s.createdAt).toLocaleString()}${s.durationSec ? ` · ${fmt(s.durationSec)}` : ''}</span></div>
          <audio controls preload="none" src="${media(round, s.file)}"></audio>
        </li>`).join('')
      : '<p class="muted empty">No stories yet. Who goes first?</p>';
  }
  $('new-round').hidden = !isCurrent || c.status !== 'ready';
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('.round-tab');
  if (!tab) return;
  const n = Number(tab.dataset.round);
  state.viewRound = n === current(state.room).n ? null : n;
  render();
});

// ---------------------------------------------------------------- [human select]
const drop = $('drop');
drop.addEventListener('click', () => $('file').click());
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') $('file').click(); });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const f = e.dataTransfer.files[0]; if (f) chooseImage(f);
});
$('file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) chooseImage(f); });

/** Downscale on the client so uploads (and the model's input) stay small. */
async function chooseImage(file) {
  if (!file.type.startsWith('image/')) return toast('Please choose an image file');
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    state.pendingImage = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
  } catch {
    return toast("This browser can't read that image — try a JPEG or PNG");
  }
  $('preview').src = URL.createObjectURL(state.pendingImage);
  $('preview').hidden = false;
  $('drop-text').hidden = true;
  render();
}

$('add-image').addEventListener('click', async () => {
  if (!state.pendingImage) return;
  const fd = new FormData();
  fd.append('image', state.pendingImage, 'image.jpg');
  fd.append('caption', $('caption').value);
  $('add-image').disabled = true;
  try {
    await api('POST', `/api/rooms/${state.room.id}/images`, fd);
    state.pendingImage = null;
    $('preview').hidden = true; $('drop-text').hidden = false; $('caption').value = ''; $('file').value = '';
    toast('Your image is in');
  } catch (err) { toast(err.message); }
  render();
});

$('remove-image').addEventListener('click', () => api('DELETE', `/api/rooms/${state.room.id}/images`).catch((e) => toast(e.message)));

// ---------------------------------------------------------------- [model compose]~
async function compose() {
  try { await api('POST', `/api/rooms/${state.room.id}/compose`); } catch (err) { toast(err.message); }
}
$('compose').addEventListener('click', compose);
$('recompose').addEventListener('click', () => { if (confirm('Replace this composite with a new composition of the same images?')) compose(); });
$('fullscreen').addEventListener('click', () => $('large').showModal());

// ---------------------------------------------------------------- [human generate]
const rec = { recorder: null, chunks: [], blob: null, started: 0, timer: null, seconds: 0 };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

$('rec').addEventListener('click', async () => {
  $('rec-error').textContent = '';
  if (rec.recorder?.state === 'recording') return rec.recorder.stop();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {
    $('rec-error').textContent = 'Microphone access was refused or is unavailable.'; return;
  }
  const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  rec.recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  rec.chunks = [];
  rec.recorder.ondataavailable = (e) => e.data.size && rec.chunks.push(e.data);
  rec.recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearInterval(rec.timer);
    rec.seconds = (Date.now() - rec.started) / 1000;
    rec.blob = new Blob(rec.chunks, { type: rec.recorder.mimeType || 'audio/webm' });
    $('rec-audio').src = URL.createObjectURL(rec.blob);
    $('rec-review').hidden = false;
    $('rec').textContent = '● Record again';
    $('rec').classList.remove('on');
    $('rec-time').hidden = true;
  };
  rec.recorder.start();
  rec.started = Date.now();
  $('rec').textContent = '■ Stop';
  $('rec').classList.add('on');
  $('rec-review').hidden = true;
  $('rec-time').hidden = false;
  $('rec-time').textContent = '0:00';
  rec.timer = setInterval(() => ($('rec-time').textContent = fmt((Date.now() - rec.started) / 1000)), 500);
});

function resetRecorder() {
  rec.blob = null; $('rec-review').hidden = true; $('story-title').value = '';
  $('rec').textContent = '● Record a story';
}
$('discard-story').addEventListener('click', resetRecorder);
$('share-story').addEventListener('click', async () => {
  if (!rec.blob) return;
  const fd = new FormData();
  const ext = rec.blob.type.includes('mp4') ? 'm4a' : rec.blob.type.includes('ogg') ? 'ogg' : 'webm';
  fd.append('audio', rec.blob, `story.${ext}`);
  fd.append('durationSec', String(rec.seconds));
  fd.append('title', $('story-title').value);
  $('share-story').disabled = true;
  try {
    await api('POST', `/api/rooms/${state.room.id}/rounds/${viewed().n}/stories`, fd);
    resetRecorder(); toast('Story shared with the family');
  } catch (err) { toast(err.message); }
  $('share-story').disabled = false;
});

// ---------------------------------------------------------------- another round
$('new-round').addEventListener('click', async () => {
  try { await api('POST', `/api/rooms/${state.room.id}/rounds`); state.viewRound = null; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  catch (err) { toast(err.message); }
});

window.addEventListener('hashchange', () => {
  if (state.room && location.hash.slice(1).toLowerCase() === state.room.id) return;
  location.reload(); // switching rooms: start clean
});
boot();
