// System X frontend. State names follow the design's identifiers (without versions).

const STORAGE_KEY = 'system-x-session-v1';

const initial = () => ({
  view: 'load',
  fileName: '',
  videoUrls: null, // video_urls*
  videoIds: null, // video_ids*
  weeks: [],
  weekIndex: 0,
  videoMetadata: null, // video_metadata*
  weeklyMetadata: null, // weekly_metadata
  summary: '', // summary
  imagePrompt: '', // image_prompt
  images: [], // image_1, image_2, … (versions kept)
  corrections: [], // correction that produced images[i] (null for image_1)
  currentImage: 0,
  correctionDraft: '',
  reflection: null, // { stageGuide, phase, entries[], draft, answerDraft }
  sessionSummary: '', // session_summary
  chat: [], // chat_message / chat_reply pairs
  chatDraft: '',
  busy: {},
  errors: {},
});

let state = load();
const app = document.getElementById('app');

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s) return { ...initial(), ...s, busy: {}, errors: {} };
  } catch {}
  return initial();
}
function save() {
  const { busy, errors, ...rest } = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
  } catch {
    // too large (huge history): keep derived state only
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...rest, videoUrls: null, videoIds: null }));
    } catch {}
  }
}
function set(patch) {
  state = { ...state, ...patch };
  save();
  render();
}

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const para = (s) => esc(s).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
const svgSrc = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtRange = (w) => `${fmtDate(w.start)} – ${fmtDate(new Date(new Date(w.end).getTime() - 1).toISOString())}`;
const spinner = (label) => `<div class="loading"><span class="spin"></span>${esc(label)}</div>`;
const errorBox = (key) => (state.errors[key] ? `<div class="error">${esc(state.errors[key])}</div>` : '');
const image = () => state.images[state.currentImage] || '';

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** Run one step with loading + error state. Returns the result or undefined on failure. */
async function step(key, fn) {
  set({ busy: { ...state.busy, [key]: true }, errors: { ...state.errors, [key]: null } });
  try {
    return await fn();
  } catch (e) {
    state.errors = { ...state.errors, [key]: e.message };
    return undefined;
  } finally {
    const busy = { ...state.busy };
    delete busy[key];
    set({ busy });
  }
}

// ---------- process 1 ----------
async function loadHistory(watchHistory, fileName) {
  set({ ...initial(), fileName, view: 'load' });
  // [tool_1 extract] watch_history -> video_urls*
  const r1 = await step('urls', () => api('/api/extract-urls', { watchHistory }));
  if (!r1) return;
  set({ videoUrls: r1.videoUrls });
  // [tool_1 extract] video_urls* -> video_ids*
  const r2 = await step('ids', () => api('/api/extract-ids', { videoUrls: r1.videoUrls }));
  if (!r2) return;
  set({ videoIds: r2.videoIds, weeks: r2.weeks, weekIndex: 0 });
}

async function analyseWeek() {
  const week = state.weeks[state.weekIndex];
  if (!week) return;
  set({ view: 'week', videoMetadata: null, weeklyMetadata: null, summary: '', imagePrompt: '', images: [], corrections: [], currentImage: 0 });
  // [tool_2 execute] video_ids* -> video_metadata*
  const r = await step('metadata', () => api('/api/fetch-metadata', { videoIds: state.videoIds, week }));
  if (!r) return;
  set({ videoMetadata: r.videoMetadata });
  // [tool_1 compose] video_metadata* -> weekly_metadata
  const c = await step('weekly', () => api('/api/compose-weekly', { videoMetadata: r.videoMetadata, week }));
  if (!c) return;
  set({ weeklyMetadata: c.weeklyMetadata });
  await runSummary();
}

// [model_1 generate]~ weekly_metadata -> summary
async function runSummary() {
  set({ summary: '', imagePrompt: '', images: [], corrections: [], currentImage: 0 });
  const r = await step('summary', () => api('/api/summary', { weeklyMetadata: state.weeklyMetadata }));
  if (!r) return;
  set({ summary: r.summary });
  await runImagePrompt();
}

// [model_1 expand]~ summary -> summary + image_prompt
async function runImagePrompt() {
  set({ imagePrompt: '', images: [], corrections: [], currentImage: 0 });
  const r = await step('imagePrompt', () => api('/api/image-prompt', { summary: state.summary }));
  if (!r) return;
  set({ imagePrompt: r.imagePrompt });
  await runImage();
}

// [model_2 generate]~ image_prompt -> image_1
async function runImage() {
  set({ images: [], corrections: [], currentImage: 0 });
  const r = await step('image', () => api('/api/image', { imagePrompt: state.imagePrompt }));
  if (!r) return;
  set({ images: [r.image], corrections: [null], currentImage: 0 });
}

// ---------- process 2 ----------
// [human specify] correction ; [model_2 modify]~ image + correction -> image_(n+1)
async function runCorrection() {
  const correction = state.correctionDraft.trim();
  if (!correction) return;
  const r = await step('modify', () => api('/api/image/modify', { image: image(), correction }));
  if (!r) return;
  set({
    images: [...state.images, r.image],
    corrections: [...state.corrections, correction],
    currentImage: state.images.length,
    correctionDraft: '',
  });
}

// ---------- process 3 ----------
function reflectionLogText(entries) {
  return (
    entries
      .map((e) => {
        let s = `[${e.stageName}] Guide: ${e.question}\nPerson: ${e.entry}`;
        if (e.followup) s += `\nFollow-up: ${e.followup}`;
        if (e.answer) s += `\nPerson: ${e.answer}`;
        return s;
      })
      .join('\n\n') || '(empty)'
  );
}

// [tool_1 select] -> stage_guide
async function selectStage(index) {
  const r = await step('stage', () => api('/api/stage', { index }));
  if (!r) return;
  if (!r.stageGuide) {
    set({ reflection: { ...state.reflection, stageGuide: null, phase: 'done' } });
    await runSessionSummary();
    return;
  }
  set({ reflection: { ...(state.reflection || { entries: [] }), stageGuide: r.stageGuide, phase: 'entry', draft: '', answerDraft: '' } });
}

async function startReflection() {
  set({ view: 'reflect', reflection: { entries: [], phase: 'entry', stageGuide: null, draft: '', answerDraft: '' }, sessionSummary: '', chat: [] });
  await selectStage(0);
}

// [human specify] reflection_log_1 -> reflection_log_2 ; then [model_1 generate]~ -> followup
async function submitEntry() {
  const rf = state.reflection;
  const text = rf.draft.trim();
  if (!text) return;
  const g = rf.stageGuide;
  const entries = [...rf.entries, { stageId: g.id, stageName: g.name, question: g.question, entry: text, followup: '', answer: '' }];
  set({ reflection: { ...rf, entries, phase: 'followup', draft: '' } });
  await runFollowup();
}

async function runFollowup() {
  const rf = state.reflection;
  const r = await step('followup', () =>
    api('/api/followup', { summary: state.summary, image: image(), stageGuide: rf.stageGuide, reflectionLog: reflectionLogText(rf.entries) }),
  );
  if (!r) return;
  const entries = rf.entries.slice();
  entries[entries.length - 1] = { ...entries[entries.length - 1], followup: r.followup };
  set({ reflection: { ...state.reflection, entries, phase: 'answer' } });
}

// [human specify] -> reflection_log_3 ; then [tool_1 select] next stage (loop)
async function submitAnswer() {
  const rf = state.reflection;
  const text = rf.answerDraft.trim();
  if (!text) return;
  const entries = rf.entries.slice();
  entries[entries.length - 1] = { ...entries[entries.length - 1], answer: text };
  set({ reflection: { ...rf, entries, answerDraft: '' } });
  await selectStage(rf.stageGuide.index + 1);
}

// [model_1 generate]~ -> session_summary
async function runSessionSummary() {
  const rf = state.reflection;
  const r = await step('sessionSummary', () =>
    api('/api/session-summary', { summary: state.summary, image: image(), stageGuide: null, reflectionLog: reflectionLogText(rf.entries) }),
  );
  if (!r) return;
  set({ sessionSummary: r.sessionSummary });
}

// ---------- process 4 ----------
// [human specify] chat_message ; [model_1 generate]~ session_summary + chat_message -> chat_reply
async function sendChat() {
  const chatMessage = state.chatDraft.trim();
  if (!chatMessage) return;
  const history = state.chat;
  set({ chat: [...history, { role: 'user', text: chatMessage }], chatDraft: '' });
  const r = await step('chat', () => api('/api/chat', { sessionSummary: state.sessionSummary, chatMessage, history }));
  if (!r) return;
  set({ chat: [...state.chat, { role: 'assistant', text: r.chatReply }] });
}

// ---------- views ----------
const STEPS = [
  ['load', '1 · Watch history', () => true],
  ['week', '2 · Your week', () => !!state.videoMetadata || state.busy.metadata],
  ['reflect', '3 · Reflect', () => !!state.reflection],
  ['talk', '4 · Talk it over', () => !!state.sessionSummary],
];

function renderSteps() {
  document.getElementById('steps').innerHTML = STEPS.map(
    ([id, label, enabled]) =>
      `<button data-view="${id}" class="${state.view === id ? 'active' : ''}" ${enabled() ? '' : 'disabled'}>${label}</button>`,
  ).join('');
}

function viewLoad() {
  const weeks = state.weeks || [];
  return `
  <section class="card narrow">
    <h2>Upload your YouTube watch history</h2>
    <p class="muted">Use <code>watch-history.json</code> from Google Takeout (YouTube and YouTube Music → history → JSON format).
      Everything is processed locally; only video ids are sent to YouTube to look up titles.</p>
    <div class="row">
      <label class="button primary">Choose file<input id="file" type="file" accept=".json,application/json" hidden></label>
      <button id="sample" class="ghost">Use sample history</button>
      ${state.fileName ? `<span class="muted">${esc(state.fileName)}</span>` : ''}
    </div>
    ${errorBox('file')}
    <ol class="pipeline">
      <li class="${state.videoUrls ? 'done' : ''}">Extract video links
        ${state.busy.urls ? spinner('extracting…') : state.videoUrls ? `<b>${state.videoUrls.length}</b> watched videos with links` : ''}
        ${errorBox('urls')}</li>
      <li class="${state.videoIds ? 'done' : ''}">Extract video ids
        ${state.busy.ids ? spinner('extracting…') : state.videoIds ? `<b>${new Set(state.videoIds.map((v) => v.videoId)).size}</b> distinct video ids` : ''}
        ${errorBox('ids')}
        ${state.videoIds ? `<details><summary>show ids</summary><div class="ids">${state.videoIds.slice(0, 200).map((v) => `<a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.videoId)}</a>`).join(' ')}${state.videoIds.length > 200 ? ' …' : ''}</div></details>` : ''}
      </li>
    </ol>
    ${
      weeks.length
        ? `<div class="row week-pick">
            <label>Week to reflect on
              <select id="week">${weeks.map((w, i) => `<option value="${i}" ${i === state.weekIndex ? 'selected' : ''}>${fmtRange(w)} · ${w.count} videos</option>`).join('')}</select>
            </label>
            <button id="analyse" class="primary" ${state.busy.metadata ? 'disabled' : ''}>Look at this week →</button>
          </div>`
        : state.videoIds
          ? '<div class="error">No dated YouTube videos found in this file.</div>'
          : ''
    }
  </section>`;
}

function bars(items, labelKey, max) {
  return `<div class="bars">${items
    .map((it) => `<div class="bar"><span class="lbl" title="${esc(it[labelKey])}">${esc(it[labelKey])}</span><span class="track"><span style="width:${(100 * it.count) / (max || 1)}%"></span></span><span class="n">${it.count}</span></div>`)
    .join('')}</div>`;
}

function viewWeekly() {
  const w = state.weeklyMetadata;
  if (!w) return '';
  const days = w.byDay.map((d) => ({ ...d, label: fmtDate(d.date + 'T12:00:00Z') }));
  const tod = Object.entries(w.byTimeOfDay).map(([label, count]) => ({ label, count }));
  return `
    <div class="stats">
      <div><div class="big">${w.totalVideos}</div><div class="muted">videos</div></div>
      <div><div class="big">${w.uniqueChannels}</div><div class="muted">channels</div></div>
    </div>
    <h4>By day</h4>${bars(days, 'label', Math.max(...days.map((d) => d.count)))}
    <h4>Time of day (UTC)</h4>${bars(tod, 'label', Math.max(...tod.map((d) => d.count)))}
    <h4>Top channels</h4>${bars(w.topChannels.map((c) => ({ ...c, label: c.channel })), 'label', w.topChannels[0]?.count)}`;
}

function viewMetadata() {
  const m = state.videoMetadata;
  if (!m) return '';
  const fallback = m.filter((v) => v.source === 'takeout').length;
  return `<details><summary>${m.length} videos fetched${fallback ? ` (${fallback} from Takeout titles, not found on YouTube)` : ''}</summary>
    <div class="videos">${m
      .map((v) => `<a class="video" href="${esc(v.url)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(v.thumbnailUrl)}" alt="" onerror="this.style.visibility='hidden'"><span><b>${esc(v.title)}</b><br><span class="muted">${esc(v.channel)} · ${fmtDate(v.watchedAt)}</span></span></a>`)
      .join('')}</div></details>`;
}

function imagePanel({ editable }) {
  if (state.busy.image) return spinner('Drawing the picture of your week… (this can take a minute)');
  if (!state.images.length) return errorBox('image') || '<div class="placeholder muted">The picture of your week will appear here.</div>';
  const versions =
    state.images.length > 1
      ? `<div class="versions">${state.images
          .map((svg, i) => `<button class="thumb ${i === state.currentImage ? 'active' : ''}" data-version="${i}" title="${esc(state.corrections[i] || 'original')}"><img src="${svgSrc(svg)}" alt=""><span>v${i + 1}</span></button>`)
          .join('')}</div>`
      : '';
  const corr = state.corrections[state.currentImage];
  return `
    <figure class="image"><img src="${svgSrc(image())}" alt="Illustration of your week of viewing"></figure>
    ${corr ? `<div class="muted small">v${state.currentImage + 1}: “${esc(corr)}”</div>` : ''}
    ${versions}
    ${
      editable
        ? `<div class="correction">
        <label for="correction">Does the picture not feel right? Tell the illustrator what to change.</label>
        <div class="row"><input id="correction" type="text" placeholder="e.g. make it calmer, add the cooking videos, less purple" value="${esc(state.correctionDraft)}">
        <button id="modify" class="primary" ${state.busy.modify ? 'disabled' : ''}>Redraw</button></div>
        ${state.busy.modify ? spinner('Redrawing…') : ''}${errorBox('modify')}
      </div>`
        : ''
    }`;
}

function viewWeek() {
  const locked = !!state.reflection;
  const regen = (id, label) => (locked ? '' : `<button class="ghost small" data-regen="${id}">${label}</button>`);
  const week = state.weeks[state.weekIndex];
  return `
  <div class="grid two">
    <section class="card">
      <h2>Your week ${week ? `<span class="muted small">${fmtRange(week)}</span>` : ''}</h2>
      ${state.busy.metadata ? spinner('Looking up the videos you watched…') : ''}${errorBox('metadata')}
      ${state.busy.weekly ? spinner('Putting the week together…') : ''}${errorBox('weekly')}
      ${viewWeekly()}
      ${viewMetadata()}
    </section>
    <section class="card">
      <h3>Summary ${state.summary ? regen('summary', '↻ regenerate') : ''}</h3>
      ${state.busy.summary ? spinner('Summarising your week…') : state.summary ? `<div class="prose">${para(state.summary)}</div>` : ''}${errorBox('summary')}
      ${
        state.imagePrompt || state.busy.imagePrompt || state.errors.imagePrompt
          ? `<details ${state.busy.imagePrompt ? 'open' : ''}><summary>Image prompt ${state.imagePrompt ? regen('imagePrompt', '↻') : ''}</summary>
              ${state.busy.imagePrompt ? spinner('Imagining a picture…') : `<p class="muted">${esc(state.imagePrompt)}</p>`}${errorBox('imagePrompt')}</details>`
          : ''
      }
      <h3>Picture of your week ${state.images.length ? regen('image', '↻ new picture') : ''}</h3>
      ${imagePanel({ editable: true })}
      ${
        state.images.length && state.summary
          ? `<div class="row end"><button id="toReflect" class="primary">${state.reflection ? 'Back to reflection →' : 'Start reflecting →'}</button></div>`
          : ''
      }
      ${locked ? '<p class="muted small">Regeneration is locked because your reflection is based on this summary. Start over to change it.</p>' : ''}
    </section>
  </div>`;
}

function viewReflect() {
  const rf = state.reflection;
  if (!rf) return '';
  const g = rf.stageGuide;
  const total = g?.total || 6;
  const doneStages = rf.phase === 'done' ? total : g ? g.index : 0;
  const progress = Array.from({ length: total }, (_, i) => `<span class="${i < doneStages ? 'done' : g && i === g.index ? 'now' : ''}"></span>`).join('');
  const log = rf.entries
    .map(
      (e, i) => `<div class="entry">
        <div class="stage-tag">${esc(e.stageName)}</div>
        <div class="q">${esc(e.question)}</div><div class="a">${para(e.entry)}</div>
        ${e.followup ? `<div class="q follow">${esc(e.followup)} ${i === rf.entries.length - 1 && rf.phase === 'answer' ? '<button class="ghost small" id="regenFollowup">↻</button>' : ''}</div>` : ''}
        ${e.answer ? `<div class="a">${para(e.answer)}</div>` : ''}
      </div>`,
    )
    .join('');
  let input = '';
  if (state.busy.stage) input = spinner('Choosing the next stage…');
  else if (rf.phase === 'entry' && g) {
    input = `<div class="stage-card"><div class="stage-tag">Stage ${g.index + 1} of ${g.total} · ${esc(g.name)}</div>
      <div class="goal">${esc(g.goal)}</div><div class="q">${esc(g.question)}</div>
      <textarea id="entry" rows="5" placeholder="Write freely…">${esc(rf.draft)}</textarea>
      <div class="row end"><button id="submitEntry" class="primary">Continue</button></div></div>`;
  } else if (rf.phase === 'followup') {
    input = state.busy.followup ? spinner('Thinking of a follow-up question…') : `${errorBox('followup')}<button id="retryFollowup" class="ghost">Try again</button>`;
  } else if (rf.phase === 'answer') {
    input = `<textarea id="answer" rows="4" placeholder="Answer the follow-up question…">${esc(rf.answerDraft)}</textarea>
      <div class="row end"><button id="submitAnswer" class="primary">${g && g.index + 1 >= g.total ? 'Finish reflection' : 'Next stage →'}</button></div>`;
  } else if (rf.phase === 'done') {
    input = state.busy.sessionSummary
      ? spinner('Summarising your session…')
      : state.sessionSummary
        ? `<div class="stage-card"><div class="stage-tag">Session summary</div><div class="prose">${para(state.sessionSummary)}</div>
            <div class="row end"><button class="ghost" id="regenSession">↻ regenerate</button><button id="toTalk" class="primary">Talk it over →</button></div></div>`
        : `${errorBox('sessionSummary')}<button id="regenSession" class="ghost">Try again</button>`;
  }
  return `
  <div class="grid reflect">
    <aside class="card sticky">
      <h3>Your week</h3>
      <figure class="image small-img"><img src="${svgSrc(image())}" alt="Illustration of your week"></figure>
      <div class="prose small">${para(state.summary)}</div>
    </aside>
    <section class="card">
      <h2>Guided reflection</h2>
      <div class="progress">${progress}</div>
      ${errorBox('stage')}
      <div class="log">${log}</div>
      ${input}
    </section>
  </div>`;
}

function viewTalk() {
  return `
  <div class="grid reflect">
    <aside class="card sticky">
      <h3>Session summary</h3>
      <div class="prose small">${para(state.sessionSummary)}</div>
    </aside>
    <section class="card chat">
      <h2>Talk it over</h2>
      <p class="muted">Ask anything about your reflection — e.g. “How could I make my plan for next week realistic?”</p>
      <div class="messages">${state.chat.map((m) => `<div class="msg ${m.role}">${para(m.text)}</div>`).join('')}
        ${state.busy.chat ? `<div class="msg assistant">${spinner('…')}</div>` : ''}${errorBox('chat')}</div>
      <div class="row"><input id="chatInput" type="text" placeholder="Your message" value="${esc(state.chatDraft)}" ${state.busy.chat ? 'disabled' : ''}>
        <button id="send" class="primary" ${state.busy.chat ? 'disabled' : ''}>Send</button></div>
    </section>
  </div>`;
}

function render() {
  renderSteps();
  const views = { load: viewLoad, week: viewWeek, reflect: viewReflect, talk: viewTalk };
  const active = document.activeElement?.id;
  app.innerHTML = views[state.view]();
  if (active && document.getElementById(active)) {
    const el = document.getElementById(active);
    el.focus();
    if (el.setSelectionRange && el.value) el.setSelectionRange(el.value.length, el.value.length);
  }
}

// ---------- events ----------
document.getElementById('steps').addEventListener('click', (e) => {
  const v = e.target.closest('button')?.dataset.view;
  if (v) set({ view: v });
});
document.getElementById('reset').addEventListener('click', () => {
  if (confirm('Clear this session and start over?')) {
    localStorage.removeItem(STORAGE_KEY);
    state = initial();
    render();
  }
});

app.addEventListener('change', async (e) => {
  if (e.target.id === 'file') {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const json = JSON.parse(await f.text());
      await loadHistory(json, f.name);
    } catch (err) {
      set({ errors: { ...state.errors, file: `Could not read file: ${err.message}` } });
    }
  }
  if (e.target.id === 'week') set({ weekIndex: Number(e.target.value) });
});

app.addEventListener('input', (e) => {
  const id = e.target.id;
  // keep drafts without re-rendering
  if (id === 'correction') state.correctionDraft = e.target.value;
  if (id === 'entry') state.reflection.draft = e.target.value;
  if (id === 'answer') state.reflection.answerDraft = e.target.value;
  if (id === 'chatInput') state.chatDraft = e.target.value;
  save();
});

app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'correction') runCorrection();
  if (e.target.id === 'chatInput') sendChat();
  if ((e.target.id === 'entry' || e.target.id === 'answer') && (e.metaKey || e.ctrlKey)) {
    e.target.id === 'entry' ? submitEntry() : submitAnswer();
  }
});

app.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.version) return set({ currentImage: Number(b.dataset.version) });
  const regen = b.dataset.regen;
  if (regen) {
    e.preventDefault();
    if (state.reflection) return;
    if (regen === 'summary') return runSummary();
    if (regen === 'imagePrompt') return runImagePrompt();
    if (regen === 'image') return runImage();
  }
  switch (b.id) {
    case 'sample': {
      const res = await fetch('/sample/watch-history.json');
      return loadHistory(await res.json(), 'sample/watch-history.json');
    }
    case 'analyse':
      return analyseWeek();
    case 'modify':
      return runCorrection();
    case 'toReflect':
      return state.reflection ? set({ view: 'reflect' }) : startReflection();
    case 'submitEntry':
      return submitEntry();
    case 'submitAnswer':
      return submitAnswer();
    case 'retryFollowup':
    case 'regenFollowup':
      set({ reflection: { ...state.reflection, phase: 'followup' } });
      return runFollowup();
    case 'regenSession':
      return runSessionSummary();
    case 'toTalk':
      return set({ view: 'talk' });
    case 'send':
      return sendChat();
  }
});

render();
