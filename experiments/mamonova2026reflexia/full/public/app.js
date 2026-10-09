// Mobile-first client. Views: Home (upload) and an analysis with tabs Overview · Image · Reflect · Chat.
const $view = document.getElementById('view');
const $tabs = document.getElementById('tabs');
const $back = document.getElementById('back');
const $title = document.getElementById('title');

const state = { analysis: null, tab: 'overview', busy: false, error: null, pollTimer: null, drafts: {} };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svgSrc = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const paras = t => esc(t).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
const spinner = msg => `<p><span class="spinner"></span>${esc(msg)}</p>`;
const COLORS = ['#e0574f', '#3b6ea8', '#f0a43a', '#5aa469', '#8e6bbf', '#9aa0a6'];

function md(text) { // tiny markdown: headings, bullets, bold
  const lines = esc(text).split('\n');
  let html = '', inList = false;
  for (const raw of lines) {
    const l = raw.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    if (/^\s*[-*] /.test(l)) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${l.replace(/^\s*[-*] /, '')}</li>`; continue; }
    if (inList) { html += '</ul>'; inList = false; }
    if (/^#+ /.test(l)) html += `<h4>${l.replace(/^#+ /, '')}</h4>`;
    else if (l.trim()) html += `<p>${l}</p>`;
  }
  return `<div class="md">${html}${inList ? '</ul>' : ''}</div>`;
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const post = (path, body = {}) => api(path, { method: 'POST', body: JSON.stringify(body) });

// ---------- routing ----------
function route() {
  const m = location.hash.match(/^#\/a\/([0-9a-f-]+)(?:\/(\w+))?/);
  clearTimeout(state.pollTimer);
  state.error = null;
  if (m) { state.tab = m[2] || 'overview'; loadAnalysis(m[1]); } else { state.analysis = null; renderHome(); }
}
window.addEventListener('hashchange', route);
$back.onclick = () => { location.hash = ''; };
$tabs.addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]');
  if (b && !b.disabled) location.hash = `#/a/${state.analysis.id}/${b.dataset.tab}`;
});

async function loadAnalysis(id) {
  try { state.analysis = await api(`/api/analyses/${id}`); } catch (e) { state.error = e.message; }
  render();
  const a = state.analysis;
  const pending = a && (!['ready', 'error'].includes(a.status) || a.reflection?.phase === 'summarizing');
  if (pending) state.pollTimer = setTimeout(() => location.hash.includes(id) && loadAnalysis(id), 2000);
}

// ---------- Home: upload watch_history ----------
async function renderHome() {
  $tabs.hidden = true; $back.hidden = true; $title.textContent = 'Rewatch';
  $view.innerHTML = `
    <section class="card">
      <h2>Reflect on your viewing</h2>
      <p>Upload your YouTube watch history from <b>Google Takeout</b> (<code>watch-history.json</code> or <code>.html</code>). We'll summarise your viewing, draw a reflective image, and guide you through a reflection.</p>
      <form id="upload">
        <label for="file">Watch-history file</label>
        <input id="file" name="file" type="file" accept=".json,.html,application/json,text/html" required>
        <label for="weeks">Period to reflect on</label>
        <select id="weeks" name="weeks"><option value="1">Last week</option><option value="4" selected>Last 4 weeks</option><option value="12">Last 12 weeks</option></select>
        <p></p>
        <button class="primary full" type="submit">Analyse my viewing</button>
        <div id="upload-msg"></div>
      </form>
    </section>
    <section class="card"><h2>Previous reflections</h2><div id="history">${spinner('Loading…')}</div></section>`;
  document.getElementById('upload').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const msg = document.getElementById('upload-msg'); msg.innerHTML = spinner('Uploading…');
    try {
      const { id } = await api('/api/analyses', { method: 'POST', body: new FormData(e.target) });
      location.hash = `#/a/${id}/overview`;
    } catch (err) { msg.innerHTML = `<p class="error">${esc(err.message)}</p>`; btn.disabled = false; }
  };
  const items = await api('/api/analyses').catch(() => []);
  const $h = document.getElementById('history');
  if ($h) $h.innerHTML = items.length ? items.map(i => `
    <div class="list-item" data-id="${i.id}"><div><b>${new Date(i.createdAt).toLocaleString()}</b><div class="muted">${i.totalVideos ?? '…'} videos · last ${i.weeks} week(s)</div></div><span class="muted">${esc(i.status)} ›</span></div>`).join('')
    : '<p class="muted">None yet.</p>';
  $h?.querySelectorAll('.list-item').forEach(el => el.onclick = () => { location.hash = `#/a/${el.dataset.id}/overview`; });
}

// ---------- Analysis views ----------
function render() {
  const a = state.analysis;
  $back.hidden = false; $title.textContent = 'Your viewing reflection';
  if (!a) { $tabs.hidden = true; $view.innerHTML = `<p class="error">${esc(state.error || 'Not found')}</p>`; return; }
  $tabs.hidden = false;
  const ready = a.status === 'ready' || (a.images.length && a.summary);
  for (const b of $tabs.querySelectorAll('button')) {
    b.classList.toggle('active', b.dataset.tab === state.tab);
    b.disabled = (b.dataset.tab === 'image' || b.dataset.tab === 'reflect') ? !ready : b.dataset.tab === 'chat' ? !a.reflection?.sessionSummary : false;
  }
  ({ overview: renderOverview, image: renderImage, reflect: renderReflect, chat: renderChat }[state.tab] || renderOverview)(a);
}

const STATUS = { fetching: 'Looking up your videos', summarizing: 'Summarising themes and emotional tones', prompting: 'Turning the summary into an image prompt', imaging: 'Drawing your reflective image' };
const currentImage = a => a.images.find(i => i.version === a.currentImageVersion) || a.images.at(-1);

function weeklyChart(wm) {
  const cats = {};
  wm.weeks.forEach(w => w.topCategories.forEach(c => { cats[c.name] = (cats[c.name] || 0) + c.count; }));
  const topCats = Object.entries(cats).sort((x, y) => y[1] - x[1]).slice(0, 5).map(c => c[0]);
  const color = n => COLORS[topCats.includes(n) ? topCats.indexOf(n) : 5];
  const max = Math.max(...wm.weeks.map(w => w.count));
  return wm.weeks.map(w => {
    const segs = {}; w.videos.forEach(v => { const k = topCats.includes(v.category) ? v.category : 'Other'; segs[k] = (segs[k] || 0) + 1; });
    return `<div class="week"><div class="week-head"><span>Week of ${esc(w.weekStart)}</span><span>${w.count} videos</span></div>
      <div class="bar" style="width:${Math.max(8, (w.count / max) * 100)}%">${Object.entries(segs).map(([k, n]) => `<span title="${esc(k)}: ${n}" style="width:${(n / w.count) * 100}%;background:${color(k)}"></span>`).join('')}</div>
      <div class="muted">Top channels: ${w.topChannels.slice(0, 3).map(c => esc(c.name)).join(', ')}</div></div>`;
  }).join('') + `<div class="legend">${[...topCats, 'Other'].map(k => `<span><i style="background:${color(k)}"></i>${esc(k)}</span>`).join('')}</div>`;
}

function renderOverview(a) {
  const img = currentImage(a);
  const working = !['ready', 'error'].includes(a.status);
  $view.innerHTML = `
    ${a.status === 'error' ? `<div class="card"><p class="error">${esc(a.error)}</p>${a.weeklyMetadata ? '<button class="secondary" data-regen="summary">Try again</button>' : ''}</div>` : ''}
    ${working ? `<div class="card">${spinner(`${STATUS[a.status] || a.status}… ${a.progress || ''}`)}</div>` : ''}
    <div class="card"><h2>Your history</h2><div class="stats">
      <div><b>${a.stats.entries}</b><span class="muted">entries</span></div>
      <div><b>${a.stats.ids}</b><span class="muted">videos in period</span></div>
      <div><b>${a.weeklyMetadata?.weeks.length ?? '…'}</b><span class="muted">weeks</span></div></div></div>
    ${img ? `<div class="card"><h2>Reflective image</h2><img class="reflective-image" alt="${esc(img.description)}" src="${svgSrc(img.svg)}">
      <p class="muted">${esc(img.description)}</p>
      <div class="row"><button class="secondary" data-go="image">Correct image</button><button class="secondary" data-regen="image" ${working ? 'disabled' : ''}>New image</button></div>
      ${a.imagePrompt ? `<details><summary>Image prompt</summary><p class="muted">${esc(a.imagePrompt)}</p></details>` : ''}</div>` : ''}
    ${a.summary ? `<div class="card"><h2>Summary</h2><div class="prose">${paras(a.summary)}</div>
      <button class="secondary" data-regen="summary" ${working ? 'disabled' : ''}>Regenerate summary &amp; image</button></div>` : ''}
    ${a.weeklyMetadata ? `<div class="card"><h2>Week by week</h2>${weeklyChart(a.weeklyMetadata)}</div>` : ''}
    ${a.status === 'ready' ? `<button class="primary full" data-go="reflect">${a.reflection ? 'Continue reflection' : 'Start guided reflection'}</button>` : ''}`;
  bindCommon(a);
}

function renderImage(a) {
  const img = currentImage(a);
  $view.innerHTML = `
    <div class="card"><h2>Reflective image · v${img.version}</h2>
      <img class="reflective-image" alt="${esc(img.description)}" src="${svgSrc(img.svg)}">
      <p class="muted">${esc(img.description)}</p>
      ${img.correction ? `<p class="muted">Corrected from v${img.basedOn}: “${esc(img.correction)}”</p>` : ''}
      ${a.images.length > 1 ? `<label>Versions (tap to make current)</label><div class="versions">${a.images.map(i => `
        <button data-version="${i.version}" class="${i.version === img.version ? 'current' : ''}"><img src="${svgSrc(i.svg)}" alt=""><small>v${i.version} ${i.source === 'corrected' ? '✎' : ''}</small></button>`).join('')}</div>` : ''}
    </div>
    <div class="card"><h2>Correct this image</h2>
      <form id="correct">
        <label for="correction">What is missing, distracting, or inaccurate?</label>
        <textarea id="correction" placeholder="e.g. There's no sign of the cooking videos I watched a lot; the dark storm feels too gloomy — my weeks were mostly calm.">${esc(state.drafts.correction || '')}</textarea>
        <p></p><button class="primary full" type="submit">Regenerate with my corrections</button>
        <div id="correct-msg"></div>
      </form></div>`;
  $view.querySelectorAll('[data-version]').forEach(b => b.onclick = async () => {
    await post(`/api/analyses/${a.id}/image/current`, { version: Number(b.dataset.version) });
    loadAnalysis(a.id);
  });
  const ta = document.getElementById('correction');
  ta.oninput = () => { state.drafts.correction = ta.value; };
  document.getElementById('correct').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const msg = document.getElementById('correct-msg'); msg.innerHTML = spinner('Redrawing your image…');
    try {
      await post(`/api/analyses/${a.id}/image/correct`, { correction: ta.value });
      state.drafts.correction = '';
      loadAnalysis(a.id);
    } catch (err) { msg.innerHTML = `<p class="error">${esc(err.message)}</p>`; btn.disabled = false; }
  };
}

function renderReflect(a) {
  const r = a.reflection;
  const img = currentImage(a);
  const context = `<div class="card"><h2>What you're reflecting on</h2><div class="context">
    <img src="${svgSrc(img.svg)}" alt="${esc(img.description)}"><p>${esc(a.summary)}</p></div></div>`;
  if (!r) {
    $view.innerHTML = context + `<div class="card"><h2>Guided reflection</h2>
      <p>You'll go through the six stages of <b>Gibbs' Reflective Cycle</b>: ${a.stages.map(esc).join(' → ')}. For each stage, write your thoughts; a follow-up question will help you go deeper.</p>
      <button class="primary full" id="start">Start reflection session</button><div id="msg"></div></div>`;
    document.getElementById('start').onclick = () => act(`/api/analyses/${a.id}/reflection/start`, {});
    return;
  }
  const idx = r.stage ? r.stageIndex : a.stages.length;
  const stepper = `<div class="stepper">${a.stages.map((_, i) => `<div class="${i < idx ? 'done' : i === idx ? 'now' : ''}" title="${esc(a.stages[i])}"></div>`).join('')}</div>`;
  let lastStage = '';
  const log = r.log.map(e => {
    const tag = e.stage !== lastStage ? `<div class="stage-tag">${esc(e.stage)}</div>` : ''; lastStage = e.stage;
    return tag + `<div class="bubble ${e.kind === 'followup' ? 'model' : 'user'}">${esc(e.text)}</div>`;
  }).join('');
  let input = '';
  if (r.phase === 'entry') {
    input = `<div class="card"><h2>Stage ${r.stage.index + 1} of ${r.stage.total}: ${esc(r.stage.title)}</h2>
      <p><b>${esc(r.stage.prompt)}</b></p><ul class="tips">${r.stage.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      <form id="say"><label for="text">Your thoughts</label><textarea id="text">${esc(state.drafts.reflect || '')}</textarea><p></p>
      <button class="primary full">Share</button><div id="msg"></div></form></div>`;
  } else if (r.phase === 'answer') {
    input = `<div class="card"><h2>${esc(r.stage.title)} · follow-up</h2><p><b>${esc(r.log.at(-1).text)}</b></p>
      <form id="say"><label for="text">Your answer</label><textarea id="text">${esc(state.drafts.reflect || '')}</textarea><p></p>
      <button class="primary full">${r.stageIndex + 1 < r.stage.total ? 'Answer & continue to next stage' : 'Answer & finish session'}</button><div id="msg"></div></form></div>`;
  } else if (r.phase === 'summarizing') {
    input = `<div class="card">${spinner('Summarising the key points of your session…')}<button class="secondary" id="retry">Retry summary</button><div id="msg"></div></div>`;
  } else {
    input = `<div class="card"><h2>Session summary</h2>${md(r.sessionSummary)}
      <div class="row"><button class="primary" data-go="chat">Keep exploring in chat</button><button class="secondary" id="restart">New session</button></div></div>`;
  }
  $view.innerHTML = context + stepper + (log ? `<div class="card log">${log}</div>` : '') + input;
  const form = document.getElementById('say');
  if (form) {
    const ta = document.getElementById('text');
    ta.oninput = () => { state.drafts.reflect = ta.value; };
    form.onsubmit = async e => {
      e.preventDefault();
      const path = r.phase === 'entry' ? 'entry' : 'answer';
      const ok = await act(`/api/analyses/${a.id}/reflection/${path}`, { text: ta.value }, path === 'entry' ? 'Thinking of a follow-up question…' : 'Saving…');
      if (ok) state.drafts.reflect = '';
    };
    ta.focus();
  }
  const retry = document.getElementById('retry');
  if (retry) retry.onclick = () => act(`/api/analyses/${a.id}/reflection/summary/retry`, {}, 'Summarising…');
  const restart = document.getElementById('restart');
  if (restart) restart.onclick = () => confirm('Start a new reflection session? The current session and chat will be replaced.') && act(`/api/analyses/${a.id}/reflection/start`, {});
  bindCommon(a);
}

function renderChat(a) {
  $view.innerHTML = `
    <div class="card"><details><summary>Your session summary</summary>${md(a.reflection.sessionSummary)}</details></div>
    <div class="card log" id="chatlog">${a.chat.length ? a.chat.map(t => t.role === 'user' ? `<div class="bubble user">${esc(t.text)}</div>` : `<div class="bubble model rich">${md(t.text)}</div>`).join('') : '<p class="muted">Ask anything about your viewing, your reflection, or your plans.</p>'}</div>
    <form id="chat" class="row"><input id="msg-in" type="text" placeholder="Message…" style="flex:1" value="${esc(state.drafts.chat || '')}"><button class="primary">Send</button></form><div id="msg"></div>`;
  const input = document.getElementById('msg-in');
  input.oninput = () => { state.drafts.chat = input.value; };
  document.getElementById('chat').onsubmit = async e => {
    e.preventDefault();
    const text = input.value.trim(); if (!text) return;
    const log = document.getElementById('chatlog');
    if (!a.chat.length) log.innerHTML = '';
    log.insertAdjacentHTML('beforeend', `<div class="bubble user">${esc(text)}</div><div class="bubble model" id="pending"><span class="spinner"></span></div>`);
    input.value = ''; e.target.querySelector('button').disabled = true;
    try { await post(`/api/analyses/${a.id}/chat`, { message: text }); state.drafts.chat = ''; loadAnalysis(a.id); }
    catch (err) { document.getElementById('pending').remove(); input.value = text; document.getElementById('msg').innerHTML = `<p class="error">${esc(err.message)}</p>`; e.target.querySelector('button').disabled = false; }
  };
  window.scrollTo(0, document.body.scrollHeight);
}

async function act(path, body, busyMsg = 'Working…') {
  const msg = document.getElementById('msg');
  $view.querySelectorAll('button').forEach(b => { b.disabled = true; });
  if (msg) msg.innerHTML = spinner(busyMsg);
  try { await post(path, body); await loadAnalysis(state.analysis.id); return true; }
  catch (err) {
    if (msg) msg.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    $view.querySelectorAll('button').forEach(b => { b.disabled = false; });
    return false;
  }
}

function bindCommon(a) {
  $view.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { location.hash = `#/a/${a.id}/${b.dataset.go}`; });
  $view.querySelectorAll('[data-regen]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await post(`/api/analyses/${a.id}/regenerate`, { from: b.dataset.regen }); } catch (e) { alert(e.message); }
    loadAnalysis(a.id);
  });
}

route();
