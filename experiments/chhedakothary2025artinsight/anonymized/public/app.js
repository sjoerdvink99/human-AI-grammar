// Owner view: P1 (start + generate), P2 (choose description), P3 (ask a describer), P4 (revise).
const $ = (id) => document.getElementById(id);
const api = async (url, body) => {
  const res = await fetch(url, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
};
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

const params = new URLSearchParams(location.search);
let sessionId = params.get('s');
let session = null;
let config = null;
let pollTimer = null;

const BUSY_TEXT = { generate: 'Describing the image…', revise: 'Revising with the voice note…' };
const MODE_LABELS = { add: 'Add new information', correct: 'Correct the descriptions', rewrite_voice: "Follow the describer's wording" };
const TOPIC_LABELS = { people: 'People', setting: 'Setting', action: "What's happening", text: 'Text in image', colors_mood: 'Colors & mood', missing: "What's missing?" };

// ---------- P1 start: r1 image + r2 instruction ----------
function initStart() {
  $('start').hidden = false;
  $('image-input').addEventListener('change', () => {
    const f = $('image-input').files[0];
    if (!f) return;
    $('image-preview').src = URL.createObjectURL(f);
    $('image-preview').hidden = false;
    $('drop-hint').textContent = f.name;
  });
  $('start-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('start-error').textContent = '';
    const f = $('image-input').files[0];
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { $('start-error').textContent = 'Image is larger than 10 MB.'; return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Uploading…';
    try {
      const imageBase64 = await fileToBase64(f);
      const s = await api('/api/sessions', { imageBase64, mime: f.type, instruction: $('instruction-input').value });
      location.search = `?s=${s.id}`;
    } catch (err) {
      $('start-error').textContent = err.message;
      btn.disabled = false; btn.textContent = 'Describe image';
    }
  });
}

function fileToBase64(f) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(f);
  });
}

// ---------- Workspace ----------
async function initWorkspace() {
  $('workspace').hidden = false;
  config = await api('/api/config');

  for (const topic of Object.keys(config.topics)) {
    $('topics').append(el('button', { textContent: TOPIC_LABELS[topic] || topic, title: config.topics[topic],
      onclick: () => act(() => api(`/api/sessions/${sessionId}/request`, { topic })) }));
    $('topics').lastChild.dataset.topic = topic;
  }
  for (const mode of Object.keys(config.modes)) {
    const b = el('button', { textContent: MODE_LABELS[mode] || mode, title: config.modes[mode],
      onclick: () => act(() => api(`/api/sessions/${sessionId}/revise`, { mode })) });
    b.dataset.mode = mode;
    $('modes').append(b);
  }
  document.querySelectorAll('button.use').forEach((b) => {
    b.onclick = () => act(() => api(`/api/sessions/${sessionId}/preferred`, { choice: b.dataset.choice }));
  });
  $('regenerate').onclick = () => {
    if (session.versions.length && !confirm('Generate new descriptions from the image? Earlier versions stay available.')) return;
    act(() => api(`/api/sessions/${sessionId}/generate`, { instruction: $('instruction').value }));
  };
  const link = `${location.origin}/describe.html?s=${sessionId}`;
  $('link').value = link; $('open-link').href = link;
  $('copy-link').onclick = () => navigator.clipboard?.writeText(link);

  await refresh();
  $('instruction').value = session.instruction;
}

async function act(fn) {
  try { session = await fn(); render(); } catch (e) { $('error').textContent = e.message; }
  schedulePoll();
}

async function refresh() {
  try { session = await api(`/api/sessions/${sessionId}`); render(); }
  catch (e) { $('error').textContent = e.message; }
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  // poll fast while a model call runs; slower while waiting for the describer's voice note
  pollTimer = setTimeout(refresh, session?.busy ? 1500 : 4000);
}

let lastNotesKey = null;

function render() {
  const s = session;
  if (!s) return;
  $('image').src = s.imageUrl;
  $('busy').hidden = !s.busy;
  $('busy-text').textContent = BUSY_TEXT[s.busy] || '';
  $('error').textContent = s.error || '';
  $('regenerate').disabled = !!s.busy;

  const cur = s.versions[s.current];
  $('title').textContent = s.title || (s.busy ? '' : 'No description yet');

  // r4, r5, r6* of the current version
  const prev = s.current > 0 ? s.versions[s.current - 1] : null;
  if (cur) {
    $('short').textContent = cur.short_description;
    $('short-count').textContent = `${cur.short_description.length} characters`;
    $('long').replaceChildren(...cur.long_description.split(/\n+/).map((p) => el('p', { textContent: p })));
    $('details').replaceChildren(...cur.details.map((d) => el('li', {
      textContent: d, className: prev && cur.source === 'revise' && !prev.details.includes(d) ? 'changed' : '' })));
  } else {
    $('short').textContent = ''; $('short-count').textContent = '';
    $('long').replaceChildren(); $('details').replaceChildren();
  }

  // P2: r7 preferred description
  document.querySelectorAll('article.descr').forEach((a) => {
    const on = s.preferred === a.dataset.choice;
    a.classList.toggle('preferred', on);
    a.querySelector('.use').textContent = on ? '✓ In use' : 'Use this one';
    a.querySelector('.use').disabled = !cur || !!s.busy;
  });

  // version history (kept so the owner can compare or revert)
  if (s.versions.length > 1) {
    $('versions').hidden = false;
    const sel = el('select', { title: 'Version' });
    s.versions.forEach((v, i) => sel.append(el('option', {
      value: i, selected: i === s.current,
      textContent: `v${i + 1} · ${v.source === 'generate' ? 'generated' : `revised (${MODE_LABELS[v.mode] || v.mode})`}`,
    })));
    sel.disabled = !!s.busy;
    sel.onchange = () => act(() => api(`/api/sessions/${sessionId}/revert`, { version: Number(sel.value) }));
    $('versions').replaceChildren(el('span', { textContent: 'Showing' }), sel,
      el('span', { textContent: `of ${s.versions.length} versions` }));
  } else $('versions').hidden = true;

  // P3: r8 topic request
  document.querySelectorAll('#topics button').forEach((b) => {
    b.setAttribute('aria-pressed', String(s.request?.topic === b.dataset.topic));
  });
  $('describer-link').hidden = !s.request;

  // r9 + r10 voice notes from the describer
  const notesKey = `${s.voiceNotes.length}:${s.request?.at}`;
  if (lastNotesKey !== notesKey) {
    lastNotesKey = notesKey;
    $('voice-notes').replaceChildren(...s.voiceNotes.slice().reverse().map((n, i) => el('div', { className: 'note' },
      el('div', {}, el('strong', { textContent: `About: ${TOPIC_LABELS[n.topic] || n.topic}` }),
        i === 0 ? el('span', { className: 'tag', textContent: 'latest' }) : ''),
      n.audioFile ? el('audio', { controls: true, src: `/api/sessions/${sessionId}/voice/${n.id}/audio` }) : '',
      el('p', { textContent: n.transcript }))));
    if (s.request && !(s.voiceNotes.at(-1)?.at > s.request.at)) {
      $('voice-notes').append(el('p', { className: 'muted', textContent: 'Waiting for the describer’s voice note…' }));
    }
  }

  // P4: r11 revision mode, enabled once a transcript exists
  const latest = s.voiceNotes.at(-1);
  $('revise-card').hidden = !latest || !cur;
  if (latest) $('revise-transcript').textContent = latest.transcript;
  document.querySelectorAll('#modes button').forEach((b) => {
    b.disabled = !!s.busy;
    b.setAttribute('aria-pressed', String(cur?.source === 'revise' && cur.voiceNoteId === latest?.id && cur.mode === b.dataset.mode));
  });
}

if (sessionId) initWorkspace(); else initStart();
