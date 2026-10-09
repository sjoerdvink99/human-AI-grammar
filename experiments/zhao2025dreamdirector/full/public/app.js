// System X frontend. Names follow design.json identifiers (without versions).
// human_1 = therapist, human_2 = client, model_1 = language model, model_2 = image model, tool = app.

const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ui = {
  sessions: [],
  emotions: [],
  session: null,
  process: 1,
  busy: {},          // action -> label while a model step runs
  drafts: {},        // unsaved text fields
  meditating: false, // full-screen meditation mode
  recorder: null,
  pollTimer: null,
};

// ---------- api ----------
async function api(path, { method = 'GET', body, raw, type } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: raw ? { 'Content-Type': type } : body ? { 'Content-Type': 'application/json' } : {},
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
const sid = () => ui.session.id;
const setField = (name, value) => api(`/sessions/${sid()}/field/${name}`, { method: 'PUT', body: { value } });

function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = `show ${isError ? 'error' : ''}`;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ''), 4000);
}

/** Run a step; marks it busy (loading state for ~ steps) and refreshes the view. */
async function step(key, label, fn) {
  if (ui.busy[key]) return;
  ui.busy[key] = label; render();
  try {
    const out = await fn();
    if (out && out.id === ui.session?.id) ui.session = out;
  } catch (e) { toast(e.message, true); }
  delete ui.busy[key]; render(); schedulePoll();
}

// ---------- derived state ----------
const S = () => ui.session;
const has = (v) => v != null && v !== '' && !(Array.isArray(v) && v.length === 0);
const done = {
  1: (s) => has(s.dream_scene) && has(s.selected_elements) && has(s.initial_emotions) && has(s.associations) && has(s.waking_triggers),
  2: (s) => s.dream_images.some((r) => r.images.some((i) => i.status === 'done')),
  3: (s) => has(s.chosen_dream_image),
  4: (s) => has(s.review_emotions),
  5: (s) => !!s.picture_book,
};
const unlocked = {
  1: () => true, 2: (s) => done[1](s), 3: (s) => done[2](s), 4: (s) => done[2](s), 5: (s) => done[4](s),
};
const PROCESSES = [
  [1, 'Describe & understand', 'Record the nightmare and explore it'],
  [2, 'Reprocess & imagine', 'Change the dream, generate images'],
  [3, 'Refine images', 'Feedback until an image fits'],
  [4, 'Meditate & review', 'Guided meditation and emotions'],
  [5, 'Picture book', 'A storybook to revisit'],
];
const pendingImages = (s) => s.dream_images.some((r) => r.images.some((i) => i.status === 'pending')) || s.book_status === 'running';
const chosenImage = (s) => s.chosen_dream_image && s.dream_images[s.chosen_dream_image.round - 1]?.images[s.chosen_dream_image.index];

// ---------- rendering helpers ----------
const ACTORS = {
  human_1: ['Therapist', 'therapist'], human_2: ['Client', 'client'],
  model_1: ['Language model', 'model'], model_2: ['Image model', 'model'], tool: ['App', 'tool'],
};
const badge = (actor) => `<span class="badge ${ACTORS[actor][1]}">${ACTORS[actor][0]}</span>`;

function card({ actor, title, body, done: isDone, locked, hint }) {
  return `<section class="card ${isDone ? 'done' : ''} ${locked ? 'locked' : ''}">
    <header>${badge(actor)}<h3>${esc(title)}</h3>${isDone ? '<span class="tick" aria-label="done">✓</span>' : ''}</header>
    ${locked ? `<p class="muted">${esc(hint || 'Complete the previous step first.')}</p>` : body}
  </section>`;
}
const busyBtn = (key, action, label, attrs = '') =>
  ui.busy[key] ? `<button class="primary" disabled><span class="spinner"></span>${esc(ui.busy[key])}</button>`
    : `<button class="primary" data-action="${action}" ${attrs}>${esc(label)}</button>`;
const regen = (key, action, label = 'Regenerate') =>
  ui.busy[key] ? `<span class="muted"><span class="spinner dark"></span>${esc(ui.busy[key])}</span>` : `<button class="ghost" data-action="${action}">↻ ${label}</button>`;
const textarea = (name, value, placeholder, rows = 4) =>
  `<textarea id="f-${name}" data-draft="${name}" rows="${rows}" placeholder="${esc(placeholder)}">${esc(ui.drafts[name] ?? value ?? '')}</textarea>`;
const saveBtn = (name, value) => {
  const dirty = ui.drafts[name] !== undefined && ui.drafts[name] !== (value ?? '');
  return `<button class="${dirty ? 'primary' : 'ghost'}" data-action="save-text" data-field="${name}" ${dirty ? '' : 'disabled'}>${dirty ? 'Save' : has(value) ? 'Saved' : 'Save'}</button>`;
};
const prose = (t) => esc(t).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');

function emotionGrid(field, selected) {
  const groups = ['negative', 'neutral', 'positive'];
  return `<div class="emotions">${groups.map((g) => `<div class="egroup"><span class="elabel">${g}</span>${ui.emotions.filter((e) => e.valence === g).map((e) =>
    `<button class="chip ${g} ${selected.includes(e.id) ? 'on' : ''}" data-action="toggle" data-field="${field}" data-id="${e.id}" aria-pressed="${selected.includes(e.id)}">${esc(e.label)}</button>`).join('')}</div>`).join('')}</div>`;
}
function chips(field, items, selected, labelFn) {
  return `<div class="chips">${items.map((it) =>
    `<button class="chip ${selected.includes(it.id) ? 'on' : ''}" data-action="toggle" data-field="${field}" data-id="${it.id}" aria-pressed="${selected.includes(it.id)}">${labelFn(it)}</button>`).join('')}</div>`;
}
const emotionNames = (ids) => ids.map((id) => ui.emotions.find((e) => e.id === id)?.label || id).join(', ');

function imageTile(im, round, index, { selectable }) {
  const chosen = S().chosen_dream_image?.round === round && S().chosen_dream_image?.index === index;
  if (im.status === 'pending') return `<div class="tile pending"><span class="spinner dark"></span><span>Painting…</span></div>`;
  if (im.status === 'error') return `<div class="tile error" title="${esc(im.error)}">Image failed<br><small>${esc(im.error).slice(0, 80)}</small></div>`;
  const inner = `<img src="/files/images/${esc(im.file)}" alt="${esc(im.caption)}"><span class="cap">${esc(im.caption)}</span>${chosen ? '<span class="chosen">Chosen</span>' : ''}`;
  return selectable
    ? `<button class="tile ${chosen ? 'is-chosen' : ''}" data-action="choose-image" data-round="${round}" data-index="${index}">${inner}</button>`
    : `<div class="tile ${chosen ? 'is-chosen' : ''}">${inner}</div>`;
}
function gallery({ selectable, latestOnly }) {
  const rounds = latestOnly ? S().dream_images.slice(-1) : [...S().dream_images].reverse();
  return rounds.map((r) => `<div class="round"><div class="round-head"><strong>Round ${r.round}</strong><span class="muted">prompt v${r.promptVersion}${r.feedback ? ` · after feedback “${esc(r.feedback)}”` : ''}</span></div>
    <div class="grid">${r.images.map((im, i) => imageTile(im, r.round, i, { selectable })).join('')}</div></div>`).join('');
}

// ---------- views ----------
function renderHome() {
  return `<div class="home">
    <h1>System X</h1><p class="lead">Therapist-led nightmare reprocessing with generative AI.</p>
    <form class="new" data-form="new-session">
      <input name="clientName" placeholder="Client name or code" autocomplete="off">
      <button class="primary">Start new session</button>
    </form>
    <h2>Sessions</h2>
    ${ui.sessions.length ? `<ul class="sessions">${ui.sessions.map((s) => `<li><button class="link" data-action="open" data-id="${s.id}"><strong>${esc(s.clientName || 'Unnamed client')}</strong><span class="muted">${new Date(s.createdAt).toLocaleString()}</span></button></li>`).join('')}</ul>` : '<p class="muted">No sessions yet.</p>'}
  </div>`;
}

function renderProcess1(s) {
  const els = s.dream_elements;
  return [
    card({ actor: 'human_1', title: 'Nightmare account', done: has(s.dream_scene), body: `
      <p class="muted">Guide the client in recalling the nightmare and type their account.</p>
      ${textarea('nightmare_text', s.nightmare_text, 'In my dream I am…', 7)}
      <div class="row">${busyBtn('p1', 'analyse', has(s.dream_scene) ? 'Re-analyse account' : 'Condense & extract elements')}</div>` }),
    card({ actor: 'model_1', title: 'Condensed dream scene', done: has(s.dream_scene), locked: !has(s.dream_scene) && !ui.busy.p1, hint: 'Appears after the account is analysed.', body: ui.busy.p1 && !has(s.dream_scene)
      ? '<p class="muted"><span class="spinner dark"></span>Condensing…</p>'
      : `<blockquote>${prose(s.dream_scene)}</blockquote>` }),
    card({ actor: 'human_2', title: 'Which dream elements matter most?', done: has(s.selected_elements), locked: !els.length, hint: 'Dream elements appear after extraction.', body: `
      <p class="muted">The client taps the elements that feel most important.</p>
      ${chips('selected_elements', els, s.selected_elements, (e) => `<small>${esc(e.kind)}</small> ${esc(e.text)}`)}
      <div class="row">${regen('extract', 'extract', 'Re-extract elements')}</div>` }),
    card({ actor: 'human_2', title: 'How does the nightmare make you feel?', done: has(s.initial_emotions), locked: !has(s.dream_scene), body: emotionGrid('initial_emotions', s.initial_emotions) }),
    card({ actor: 'human_1', title: 'Associations with past experiences', done: has(s.associations), locked: !has(s.dream_scene), body: `
      ${textarea('associations', s.associations, 'Notes linking the dream to past experiences…')}<div class="row">${saveBtn('associations', s.associations)}</div>` }),
    card({ actor: 'human_1', title: 'Possible waking-life triggers', done: has(s.waking_triggers), locked: !has(s.dream_scene), body: `
      ${textarea('waking_triggers', s.waking_triggers, 'Events or situations that may trigger the nightmare…')}<div class="row">${saveBtn('waking_triggers', s.waking_triggers)}</div>` }),
    done[1](s) ? `<div class="next"><button class="primary" data-action="goto" data-p="2">Continue to reprocessing →</button></div>` : '',
  ].join('');
}

function contextPanel(s, { elements = true } = {}) {
  const sel = s.dream_elements.filter((e) => s.selected_elements.includes(e.id)).map((e) => esc(e.text)).join(' · ');
  return `<aside class="context"><h4>Nightmare</h4><p>${esc(s.dream_scene)}</p>
    ${elements ? `<h4>Important elements</h4><p>${sel}</p>` : ''}
    <h4>Emotions</h4><p>${esc(emotionNames(s.initial_emotions))}</p></aside>`;
}

function renderProcess2(s) {
  const sugg = s.positive_suggestions;
  const words = sugg.filter((x) => x.kind === 'word'), alts = sugg.filter((x) => x.kind === 'alternative');
  const chosen = sugg.filter((x) => s.selected_changes.includes(x.id));
  const chainBusy = ui.busy.chain;
  return contextPanel(s) + [
    card({ actor: 'model_1', title: 'Positive words & alternative elements', done: sugg.length > 0, body: sugg.length
      ? `<div class="row">${regen('suggest', 'suggest')}</div>`
      : `<p class="muted">Draws on the scene, chosen elements, emotions, associations and triggers.</p><div class="row">${busyBtn('suggest', 'suggest', 'Suggest positive changes')}</div>` }),
    card({ actor: 'human_2', title: 'Choose ideas for changing the nightmare', done: has(s.selected_changes), locked: !sugg.length, hint: 'Suggestions appear first.', body: `
      <h4>Positive words</h4>${chips('selected_changes', words, s.selected_changes, (x) => esc(x.text))}
      <h4>Alternative elements</h4>${chips('selected_changes', alts, s.selected_changes, (x) => `${esc(x.text)}${x.replaces ? `<small> instead of ${esc(x.replaces)}</small>` : ''}`)}` }),
    card({ actor: 'human_1', title: 'Intended changes', done: has(s.reprocess_instruction), locked: !has(s.selected_changes), hint: 'The client chooses changes first.', body: `
      <p class="muted">Client's choices: ${chosen.map((x) => `<mark>${esc(x.text)}</mark>`).join(' ')}</p>
      ${textarea('reprocess_instruction', s.reprocess_instruction, 'Describe how the dream should change, in the client’s words…')}
      <div class="row">${saveBtn('reprocess_instruction', s.reprocess_instruction)}</div>` }),
    card({ actor: 'model_1', title: 'Positive dream ending', done: has(s.reprocessed_ending), locked: !has(s.reprocess_instruction), hint: 'Write the intended changes first.', body: has(s.reprocessed_ending)
      ? `<blockquote>${prose(s.reprocessed_ending)}</blockquote><div class="row">${regen('ending', 'ending', 'Rewrite ending')}</div>`
      : `<div class="row">${busyBtn('chain', 'chain', 'Develop ending & generate images')}</div>` }),
    card({ actor: 'model_1', title: 'Image prompt', done: has(s.image_prompt), locked: !has(s.reprocessed_ending) && !chainBusy, hint: 'Prepared from the ending.', body: has(s.image_prompt)
      ? `<p class="prompt">${esc(s.image_prompt.at(-1).text)}</p><div class="row">${regen('imgprompt', 'image-prompt', 'Re-prepare prompt')}</div>`
      : `<p class="muted">${chainBusy ? '<span class="spinner dark"></span>Waiting for the ending…' : ''}</p><div class="row">${chainBusy ? '' : busyBtn('imgprompt', 'image-prompt', 'Prepare image prompt')}</div>` }),
    card({ actor: 'model_2', title: 'Four alternative dream images', done: done[2](s), locked: !has(s.image_prompt) && !chainBusy, hint: 'Generated from the image prompt.', body: s.dream_images.length
      ? `${gallery({ selectable: false, latestOnly: true })}<div class="row">${regen('images', 'images', 'Generate four new candidates')}<button class="ghost" data-action="goto" data-p="3">Refine with feedback →</button><button class="primary" data-action="goto" data-p="4">Client picks an image →</button></div>`
      : `<div class="row">${chainBusy ? '<span class="muted"><span class="spinner dark"></span>Waiting for the prompt…</span>' : busyBtn('images', 'images', 'Generate images')}</div>` }),
  ].join('');
}

function renderProcess3(s) {
  const versions = s.image_prompt;
  const anyPending = s.dream_images.at(-1)?.images.some((i) => i.status === 'pending');
  return [
    card({ actor: 'human_1', title: 'Feedback on the images', done: false, body: `
      <p class="muted">If the images don’t match the client’s intended positive dream, describe what to change. The prompt is revised and four new candidates are painted. Repeat until the client is satisfied.</p>
      ${textarea('image_feedback', '', 'e.g. The forest should be bright daytime; the dog should be small and friendly…', 3)}
      <div class="row">${anyPending ? '<span class="muted">Wait for the current round to finish.</span>' : busyBtn('refine', 'refine', s.dream_images.length > 1 ? 'Refine again' : 'Revise prompt & regenerate')}
      <button class="ghost" data-action="goto" data-p="4">Client is satisfied →</button></div>` }),
    card({ actor: 'model_1', title: 'Image prompt versions', done: false, body: `<ol class="versions" reversed>${[...versions].reverse().map((p) => `<li><strong>v${p.version}</strong>${p.feedback ? ` <span class="muted">after “${esc(p.feedback)}”</span>` : ''}<p class="prompt">${esc(p.text)}</p></li>`).join('')}</ol>` }),
    card({ actor: 'model_2', title: 'Image rounds', done: false, body: gallery({ selectable: false }) }),
  ].join('');
}

function renderProcess4(s) {
  const im = chosenImage(s);
  const review = s.text_review;
  return [
    card({ actor: 'human_2', title: 'Choose your preferred dream image', done: has(s.chosen_dream_image), body: `<p class="muted">Tap the image that feels best. All rounds are kept.</p>${gallery({ selectable: true })}` }),
    card({ actor: 'model_1', title: 'Personalised meditation', done: has(s.meditation_text), locked: !im, hint: 'Choose an image first.', body: has(s.meditation_text)
      ? `<div class="script">${prose(s.meditation_text)}</div><div class="row">${regen('meditation', 'meditation', 'Rewrite meditation')}</div>`
      : `<p class="muted">Uses the original nightmare, its negative emotions and the desired changes.</p><div class="row">${busyBtn('meditation', 'meditation', 'Write meditation script')}</div>` }),
    card({ actor: 'human_1', title: 'Review the script for positivity', done: !!review?.approved, locked: !has(s.meditation_text), hint: 'Appears after the script is written.', body: `
      <label class="check"><input type="checkbox" id="review-approved" ${review?.approved ? 'checked' : ''}> The script is positive and suitable for this client</label>
      ${textarea('text_review', review?.comment, 'Review notes (e.g. passages to soften)…', 2)}
      <div class="row"><button class="primary" data-action="save-review">Save review</button>${review ? `<span class="muted">${review.approved ? 'Approved' : 'Not approved — rewrite the meditation or note changes'}</span>` : ''}</div>` }),
    card({ actor: 'human_1', title: 'Guide the meditation', done: has(s.spoken_meditation), locked: !review?.approved, hint: 'Approve the script first.', body: `
      <p class="muted">Read the script aloud while the client looks at the chosen image. You can record the reading.</p>
      <div class="row"><button class="primary" data-action="meditate">Start meditation view</button></div>
      ${s.spoken_meditation ? `<audio controls src="/files/audio/${esc(s.spoken_meditation.file)}"></audio>` : ''}` }),
    card({ actor: 'human_2', title: 'How do you feel about the nightmare now?', done: has(s.review_emotions), locked: !has(s.meditation_text) || !review?.approved, hint: 'After the meditation.', body: emotionGrid('review_emotions', s.review_emotions) }),
    done[4](s) ? `<div class="next"><button class="primary" data-action="goto" data-p="5">After the session: picture book →</button></div>` : '',
  ].join('');
}

function renderMeditation(s) {
  const im = chosenImage(s);
  const rec = ui.recorder;
  return `<div class="meditation">
    <div class="med-img">${im ? `<img src="/files/images/${esc(im.file)}" alt="${esc(im.caption)}">` : ''}</div>
    <div class="med-text">${prose(s.meditation_text)}</div>
    <div class="med-bar">${badge('human_1')}
      ${rec ? `<button class="danger" data-action="rec-stop">■ Stop recording</button><span class="rec-dot"></span>`
        : `<button class="primary" data-action="rec-start">● Record reading</button>`}
      <button class="ghost light" data-action="meditate-close">Close</button></div>
  </div>`;
}

function renderProcess5(s) {
  const running = s.book_status === 'running';
  return [
    card({ actor: 'tool', title: 'Create the dream picture book', done: !!s.picture_book, body: `
      <p class="muted">After the session, the revised dream is split into 4–7 scenes, each illustrated, and assembled into a storybook the client can revisit.</p>
      <div class="row">${running ? '<span class="muted"><span class="spinner dark"></span>Creating picture book…</span>' : `<button class="primary" data-action="book">${s.picture_book || s.book_status === 'error' ? 'Create again' : 'Create picture book'}</button>`}
      ${s.picture_book ? `<a class="button primary" href="/files/books/${esc(s.picture_book.file)}" target="_blank" rel="noopener">Open picture book ↗</a>` : ''}</div>
      ${s.book_status === 'error' ? `<p class="error-text">${esc(s.book_error)}</p>` : ''}` }),
    card({ actor: 'model_1', title: 'Scenes', done: s.scene_segments.length > 0, locked: !s.scene_segments.length, hint: running ? 'Dividing the narrative into scenes…' : 'Not created yet.', body: `
      <ol class="scenes">${s.scene_segments.map((x, i) => {
        const im = s.book_images[i];
        return `<li><div class="scene-img">${im ? (im.status === 'done' ? `<img src="/files/images/${esc(im.file)}" alt="${esc(im.caption)}">` : im.status === 'pending' ? '<span class="spinner dark"></span>' : '<small>failed</small>') : ''}</div>
          <div><strong>${esc(x.title)}</strong><p>${esc(x.text)}</p>${s.book_image_prompts[i] ? `<details><summary>Illustration prompt</summary><p class="prompt">${esc(s.book_image_prompts[i])}</p></details>` : ''}</div></li>`;
      }).join('')}</ol>` }),
  ].join('');
}

function render() {
  // keep focus and caret while re-rendering
  const active = document.activeElement;
  const focusId = active?.id, selStart = active?.selectionStart, selEnd = active?.selectionEnd;
  const scrollY = window.scrollY;

  if (!ui.session) { if (location.hash) history.replaceState(null, '', location.pathname); $app.innerHTML = renderHome(); return; }
  const s = ui.session;
  if (ui.meditating) { $app.innerHTML = renderMeditation(s); return; }
  if (!unlocked[ui.process](s)) ui.process = 1;
  const hash = `#/s/${s.id}/${ui.process}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  const views = { 1: renderProcess1, 2: renderProcess2, 3: renderProcess3, 4: renderProcess4, 5: renderProcess5 };
  $app.innerHTML = `<div class="layout">
    <nav class="rail">
      <button class="link back" data-action="home">← Sessions</button>
      <div class="client"><input id="f-clientName" value="${esc(s.clientName)}" data-action-change="client-name" aria-label="Client name" placeholder="Client name"></div>
      <ol>${PROCESSES.map(([n, t, d]) => `<li><button class="proc ${ui.process === n ? 'active' : ''} ${done[n](s) ? 'complete' : ''}" data-action="goto" data-p="${n}" ${unlocked[n](s) ? '' : 'disabled'}>
        <span class="num">${done[n](s) ? '✓' : n}</span><span><strong>${t}</strong><small>${d}</small></span></button></li>`).join('')}</ol>
      <div class="legend">${Object.keys(ACTORS).map(badge).join('')}</div>
    </nav>
    <main class="main p${ui.process}"><h2>${PROCESSES[ui.process - 1][1]}</h2>${views[ui.process](s)}</main>
  </div>`;
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus(); if (selStart != null && el.setSelectionRange) el.setSelectionRange(selStart, selEnd); }
  }
  window.scrollTo(0, scrollY);
}

// ---------- polling for background image generation ----------
function schedulePoll() {
  clearTimeout(ui.pollTimer);
  if (!ui.session || !pendingImages(ui.session)) return;
  ui.pollTimer = setTimeout(async () => {
    try { ui.session = await api(`/sessions/${sid()}`); render(); } catch {}
    schedulePoll();
  }, 2500);
}

// ---------- actions ----------
const actions = {
  async home() { ui.session = null; ui.meditating = false; ui.drafts = {}; ui.sessions = await api('/sessions'); render(); },
  async open(el) { ui.session = await api(`/sessions/${el.dataset.id}`); ui.drafts = {}; ui.process = 1; render(); schedulePoll(); },
  goto(el) { ui.process = Number(el.dataset.p); render(); window.scrollTo(0, 0); },

  // process 1: [model_1 modify]~ then [model_1 extract]
  analyse() {
    const nightmare_text = ui.drafts.nightmare_text ?? S().nightmare_text;
    step('p1', 'Condensing the account…', async () => {
      ui.session = await api(`/sessions/${sid()}/condense`, { method: 'POST', body: { nightmare_text } });
      delete ui.drafts.nightmare_text;
      ui.busy.p1 = 'Extracting dream elements…'; render();
      return api(`/sessions/${sid()}/extract`, { method: 'POST' });
    });
  },
  extract() { step('extract', 'Extracting…', () => api(`/sessions/${sid()}/extract`, { method: 'POST' })); },

  // [human select] on chips / emotions — saved immediately
  async toggle(el) {
    const field = el.dataset.field, id = el.dataset.id;
    const cur = S()[field];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    S()[field] = next; render();
    try { ui.session = await setField(field, next); } catch (e) { toast(e.message, true); }
    render();
  },
  // [human_1 specify]
  async ['save-text'](el) {
    const f = el.dataset.field;
    try { ui.session = await setField(f, ui.drafts[f] ?? ''); delete ui.drafts[f]; toast('Saved'); } catch (e) { toast(e.message, true); }
    render();
  },

  // process 2
  suggest() { step('suggest', 'Suggesting…', () => api(`/sessions/${sid()}/suggest`, { method: 'POST' })); },
  chain() {
    step('chain', 'Writing positive ending…', async () => {
      ui.session = await api(`/sessions/${sid()}/ending`, { method: 'POST' });
      ui.busy.chain = 'Preparing image prompt…'; render();
      ui.session = await api(`/sessions/${sid()}/image-prompt`, { method: 'POST' });
      ui.busy.chain = 'Starting image generation…'; render();
      return api(`/sessions/${sid()}/images`, { method: 'POST' });
    });
  },
  ending() { step('ending', 'Rewriting…', () => api(`/sessions/${sid()}/ending`, { method: 'POST' })); },
  ['image-prompt']() { step('imgprompt', 'Preparing…', () => api(`/sessions/${sid()}/image-prompt`, { method: 'POST' })); },
  images() { step('images', 'Starting…', () => api(`/sessions/${sid()}/images`, { method: 'POST' })); },

  // process 3 loop
  refine() {
    const feedback = ui.drafts.image_feedback || '';
    if (feedback.trim().length < 3) return toast('Write feedback first', true);
    step('refine', 'Revising prompt…', async () => {
      const out = await api(`/sessions/${sid()}/refine`, { method: 'POST', body: { feedback } });
      delete ui.drafts.image_feedback;
      return out;
    });
  },

  // process 4
  async ['choose-image'](el) {
    const value = { round: Number(el.dataset.round), index: Number(el.dataset.index) };
    const prev = S().chosen_dream_image;
    if (S().meditation_text && (prev?.round !== value.round || prev?.index !== value.index)
      && !confirm('Choosing another image clears the current meditation script. Continue?')) return;
    try { ui.session = await setField('chosen_dream_image', value); } catch (e) { toast(e.message, true); }
    render();
  },
  meditation() { step('meditation', 'Writing meditation…', () => api(`/sessions/${sid()}/meditation`, { method: 'POST' })); },
  async ['save-review']() {
    const approved = document.getElementById('review-approved').checked;
    const comment = ui.drafts.text_review ?? S().text_review?.comment ?? '';
    try { ui.session = await setField('text_review', { approved, comment }); delete ui.drafts.text_review; toast('Review saved'); } catch (e) { toast(e.message, true); }
    render();
  },
  meditate() { ui.meditating = true; render(); window.scrollTo(0, 0); },
  ['meditate-close']() { if (ui.recorder) actions['rec-stop'](); ui.meditating = false; render(); },
  async ['rec-start']() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream); const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        try { ui.session = await api(`/sessions/${sid()}/audio`, { method: 'POST', raw: blob, type: blob.type.split(';')[0] }); toast('Recording saved'); }
        catch (e) { toast(e.message, true); }
        render();
      };
      rec.start(); ui.recorder = rec; render();
    } catch (e) { toast(`Microphone unavailable: ${e.message}`, true); }
  },
  ['rec-stop']() { ui.recorder?.stop(); ui.recorder = null; render(); },

  // process 5
  book() { step('book', 'Starting…', () => api(`/sessions/${sid()}/book`, { method: 'POST' })); },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el); }
});
document.addEventListener('input', (e) => {
  const name = e.target.dataset?.draft;
  if (!name) return;
  const before = ui.drafts[name];
  ui.drafts[name] = e.target.value;
  if (before === undefined) render(); // enable the Save button on first edit
  else { const b = document.querySelector(`[data-action="save-text"][data-field="${name}"]`); if (b) { b.disabled = false; b.className = 'primary'; b.textContent = 'Save'; } }
});
document.addEventListener('change', async (e) => {
  if (e.target.dataset?.actionChange === 'client-name') {
    try { ui.session = await setField('clientName', e.target.value); } catch (err) { toast(err.message, true); }
  }
});
document.addEventListener('submit', async (e) => {
  if (e.target.dataset.form !== 'new-session') return;
  e.preventDefault();
  const clientName = new FormData(e.target).get('clientName');
  ui.session = await api('/sessions', { method: 'POST', body: { clientName } });
  ui.process = 1; render();
});

(async () => {
  ui.emotions = await api('/emotions');
  ui.sessions = await api('/sessions');
  const m = location.hash.match(/^#\/s\/([a-f0-9]{12})\/(\d)/);
  if (m) { try { ui.session = await api(`/sessions/${m[1]}`); ui.process = Number(m[2]); } catch { /* fall back to home */ } }
  render(); schedulePoll();
})();
