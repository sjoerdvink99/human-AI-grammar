// System X front end. Each render function is named after the design step it serves.
const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(k));
  return n;
};
const file = (name) => `/files/${name}`;

let S = null; // server state
const ui = {
  refPicks: {},        // refId -> Set of keywords (human select, process 1)
  recPicks: new Set(), // recommended keywords picked (human select, process 2)
  merge: new Set(),    // merge_keywords (human select, processes 4/5)
  arrangement: null,   // selected_arrangement: refId, or null = model-generated layouts (process 5)
  jobs: new Map(),     // jobId -> {label, stage}
  openPatches: new Set(),
};

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {},
    ...opts,
    body: opts.body && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
const toast = (msg) => { const t = el('div', { class: 'toast' }, msg); document.body.append(t); setTimeout(() => t.remove(), 4000); };

async function refresh() { S = await api('/api/state'); render(); }

function trackJob(jobId, label) {
  ui.jobs.set(jobId, { label, stage: 'starting' });
  renderJobs();
}
async function pollJobs() {
  for (const [jid, j] of ui.jobs) {
    try {
      const r = await api(`/api/jobs/${jid}`);
      j.stage = r.stage;
      if (r.status !== 'running') {
        ui.jobs.delete(jid);
        if (r.status === 'error') toast(`${j.label} failed: ${r.error}`);
      }
    } catch { ui.jobs.delete(jid); }
  }
  if (ui.jobs.size || S?.references.some((r) => r.status === 'processing')) await refresh();
  renderJobs();
}
setInterval(pollJobs, 1500);

function renderJobs() {
  const box = $('#jobs');
  box.replaceChildren(...[...ui.jobs.values()].map((j) => el('span', { class: 'job' }, el('i', { class: 'spin' }), `${j.label}: ${j.stage}`)));
}

function render() {
  renderReferences();
  renderBoard();
  renderRecommendations();
  renderGenerate();
  renderGenerations();
}

// ---------- Process 1: references, keywords, segments, arrangement ----------
function renderReferences() {
  $('#refs').replaceChildren(...S.references.map((ref) => {
    const picks = (ui.refPicks[ref.id] ||= new Set());
    const onBoard = new Set(S.selectedKeywords.map((k) => k.text));
    const img = el('div', { class: 'ref-img' },
      el('img', { src: file(ref.file), alt: ref.name }),
      ...(ref.segments || []).map((s) => el('div', {
        class: 'seg', title: s.label,
        style: `left:${s.x * 100}%;top:${s.y * 100}%;width:${s.w * 100}%;height:${s.h * 100}%`,
      }, el('span', {}, s.label))));
    const status = ref.status === 'processing'
      ? el('p', { class: 'muted' }, el('i', { class: 'spin' }), 'Analysing…')
      : ref.status === 'error' ? el('p', { class: 'err' }, `Failed: ${ref.error}`) : null;
    const patchesOpen = ui.openPatches.has(ref.id);
    const patches = ref.captions?.length ? el('details', { open: patchesOpen, ontoggle: (e) => e.target.open ? ui.openPatches.add(ref.id) : ui.openPatches.delete(ref.id) },
      el('summary', {}, `Patches & captions (${ref.patches.length})`),
      el('div', { class: 'patches' }, ref.patches.map((p, i) => el('figure', {}, el('img', { src: file(p.file) }), el('figcaption', {}, ref.captions[i] || '…'))))) : null;
    const chips = el('div', { class: 'chips' }, (ref.keywords || []).map((k) => el('button', {
      class: `chip ${picks.has(k) ? 'on' : ''} ${onBoard.has(k) ? 'used' : ''}`,
      title: onBoard.has(k) ? 'already on the mood board' : 'click to select',
      disabled: onBoard.has(k),
      onclick: () => { picks.has(k) ? picks.delete(k) : picks.add(k); renderReferences(); },
    }, k)));
    const add = ref.keywords?.length ? el('button', {
      disabled: !picks.size,
      onclick: async () => {
        try { S = await api('/api/board/compose', { method: 'POST', body: { keywords: [...picks], source: 'reference', refId: ref.id } }); picks.clear(); render(); } catch (e) { toast(e.message); }
      },
    }, `Add ${picks.size || ''} to mood board`) : null;
    return el('article', { class: 'ref' },
      el('div', { class: 'ref-head' }, el('strong', {}, ref.name || 'reference'),
        el('button', { class: 'ghost small', onclick: async () => { S = await api(`/api/references/${ref.id}`, { method: 'DELETE' }); render(); } }, 'remove')),
      img, status, patches, chips, add);
  }));
  if (!S.references.length) $('#refs').append(el('p', { class: 'muted' }, 'Upload one or more reference images to extract keywords and layouts.'));
}

$('#upload').addEventListener('change', async (e) => {
  for (const f of e.target.files) {
    const fd = new FormData();
    fd.append('image', f);
    try { const r = await api('/api/references', { method: 'POST', body: fd }); trackJob(r.job, `Analysing ${f.name}`); } catch (err) { toast(err.message); }
  }
  e.target.value = '';
  refresh();
});

// ---------- mood board: tool_4 compose output, human modify ----------
function renderBoard() {
  $('#board-version').textContent = `v${S.moodBoard.version} · ${S.moodBoard.items.length} cards`;
  const board = $('#board');
  board.replaceChildren(...S.moodBoard.items.map((it) => {
    const card = el('div', { class: `card src-${it.source} ${ui.merge.has(it.keyword) ? 'merge' : ''}`, style: `left:${it.x}px;top:${it.y}px` },
      it.crop ? el('img', { src: file(it.crop), draggable: 'false' }) : el('div', { class: 'noimg' }, it.source === 'manual' ? '✎' : '✦'),
      el('label', { class: 'kw' },
        el('input', { type: 'checkbox', checked: ui.merge.has(it.keyword), onchange: (e) => { e.target.checked ? ui.merge.add(it.keyword) : ui.merge.delete(it.keyword); renderBoard(); renderGenerate(); } }),
        it.keyword),
      el('button', { class: 'x', title: 'remove from board', onclick: async () => {
        ui.merge.delete(it.keyword);
        S = await api(`/api/board/items/${it.id}`, { method: 'DELETE' }); render();
      } }, '×'));
    enableDrag(card, it);
    return card;
  }));
  if (!S.moodBoard.items.length) board.append(el('p', { class: 'muted empty' }, 'Selected keywords appear here as cards.'));
}

function enableDrag(card, it) {
  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input,button,label')) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, ox = it.x, oy = it.y;
    card.classList.add('dragging');
    card.setPointerCapture(e.pointerId);
    const move = (ev) => { it.x = Math.max(0, ox + ev.clientX - sx); it.y = Math.max(0, oy + ev.clientY - sy); card.style.left = `${it.x}px`; card.style.top = `${it.y}px`; };
    const up = async () => {
      card.removeEventListener('pointermove', move);
      card.removeEventListener('pointerup', up);
      card.classList.remove('dragging');
      if (it.x !== ox || it.y !== oy) {
        S.moodBoard = await api(`/api/board/items/${it.id}`, { method: 'PATCH', body: { x: it.x, y: it.y } });
        $('#board-version').textContent = `v${S.moodBoard.version} · ${S.moodBoard.items.length} cards`;
      }
    };
    card.addEventListener('pointermove', move);
    card.addEventListener('pointerup', up);
  });
}

// ---------- Process 2: model_2 expand + human select ----------
$('#recommend').addEventListener('click', async (e) => {
  const b = e.target;
  b.disabled = true; b.textContent = 'Thinking…';
  try { S = await api('/api/recommend', { method: 'POST' }); ui.recPicks.clear(); render(); } catch (err) { toast(err.message); }
  b.disabled = false;
});
function renderRecommendations() {
  $('#recommend').textContent = S.recommendedKeywords.length ? 'Recommend again' : 'Recommend';
  $('#recs').replaceChildren(...S.recommendedKeywords.map((k) => el('button', {
    class: `chip rec ${ui.recPicks.has(k) ? 'on' : ''}`,
    onclick: () => { ui.recPicks.has(k) ? ui.recPicks.delete(k) : ui.recPicks.add(k); renderRecommendations(); },
  }, k)));
  const add = $('#add-recs');
  add.hidden = !S.recommendedKeywords.length;
  add.disabled = !ui.recPicks.size;
}
$('#add-recs').addEventListener('click', async () => {
  try { S = await api('/api/board/compose', { method: 'POST', body: { keywords: [...ui.recPicks], source: 'recommended' } }); ui.recPicks.clear(); render(); } catch (e) { toast(e.message); }
});

// ---------- Process 3: human specify ----------
$('#manual-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('#manual').value.trim();
  if (!v) return;
  try { S = await api('/api/board/compose', { method: 'POST', body: { keywords: [v], source: 'manual' } }); $('#manual').value = ''; render(); } catch (err) { toast(err.message); }
});

// ---------- Processes 4 & 5: human select merge keywords + arrangement ----------
function layoutThumb(boxes, labels = false) {
  const svg = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" fill="#fff"/>${boxes.map((b, i) =>
    `<rect x="${b.x * 100}" y="${b.y * 100}" width="${b.w * 100}" height="${b.h * 100}" fill="hsla(${(i * 67) % 360},60%,60%,.25)" stroke="hsl(${(i * 67) % 360},50%,40%)" stroke-width="1"/>${labels && b.name ? `<text x="${b.x * 100 + 1}" y="${b.y * 100 + 6}" font-size="6">${b.name.replace(/[<&]/g, '')}</text>` : ''}`).join('')}</svg>`;
  const d = el('div', { class: 'thumb' });
  d.innerHTML = svg;
  return d;
}
function renderGenerate() {
  for (const k of [...ui.merge]) if (!S.selectedKeywords.some((s) => s.text === k)) ui.merge.delete(k);
  $('#merge-list').replaceChildren(...(ui.merge.size ? [...ui.merge].map((k) => el('span', { class: 'chip on' }, k)) : [el('span', { class: 'muted' }, 'tick 2+ cards on the board')]));
  const refs = S.references.filter((r) => r.arrangement);
  if (ui.arrangement && !refs.some((r) => r.id === ui.arrangement)) ui.arrangement = null;
  const opt = (value, title, thumb) => el('button', {
    class: `arr ${ui.arrangement === value ? 'on' : ''}`,
    onclick: () => { ui.arrangement = value; renderGenerate(); },
  }, thumb, el('span', {}, title));
  $('#arrangements').replaceChildren(
    opt(null, 'New layouts (model)', el('div', { class: 'thumb auto' }, '✦')),
    ...refs.map((r) => opt(r.id, `From ${r.name}`, layoutThumb(r.arrangement.boxes))));
  $('#merge').disabled = ui.merge.size < 2;
}
$('#merge').addEventListener('click', async () => {
  try {
    const r = await api('/api/merge', { method: 'POST', body: { keywords: [...ui.merge], arrangementRefId: ui.arrangement } });
    trackJob(r.job, ui.arrangement ? 'Merging with reference layout' : 'Merging with new layouts');
    refresh();
  } catch (e) { toast(e.message); }
});

// ---------- outputs of processes 4, 5, 6 ----------
function renderGenerations() {
  $('#generations').replaceChildren(...S.generations.map((g) => {
    const title = g.process === 6
      ? `More like: “${g.chosenDescription}”`
      : `${g.mergeKeywords.join(' + ')} · ${g.process === 4 ? `layout from ${S.references.find((r) => r.id === g.arrangementRefId)?.name || 'reference'}` : 'model layouts'}`;
    return el('div', { class: `gen p${g.process}` },
      el('h3', {}, title, g.status === 'running' ? el('i', { class: 'spin' }) : null),
      g.status === 'error' ? el('p', { class: 'err' }, g.error) : null,
      el('div', { class: 'ideas' }, g.ideas.map((idea) => ideaCard(g, idea))));
  }));
}
function ideaCard(g, idea) {
  const visual = idea.sketch
    ? el('img', { class: 'sketch', src: file(idea.sketch), alt: 'sketch' })
    : idea.status === 'error' ? el('div', { class: 'sketch err' }, `Render failed: ${idea.error}`)
      : el('div', { class: 'sketch pending' }, el('i', { class: 'spin' }), idea.image ? 'sketching…' : 'rendering…');
  return el('div', { class: 'idea' },
    visual,
    g.process === 6 ? el('div', { class: 'muted small' }, `Layout: ${idea.layoutName}`) : el('p', { class: 'desc' }, idea.description),
    el('details', {}, el('summary', {}, `Objects (${idea.objects.length}) & layout`),
      el('ul', {}, idea.objects.map((o) => el('li', {}, el('b', {}, o.name), o.detail ? ` — ${o.detail}` : ''))),
      layoutThumb(idea.placed, true)),
    g.process === 4 && idea.status === 'done'
      ? el('button', { onclick: async () => {
        try { const r = await api('/api/more', { method: 'POST', body: { genId: g.id, ideaId: idea.id } }); trackJob(r.job, 'More like this'); refresh(); } catch (e) { toast(e.message); }
      } }, 'More like this')
      : null);
}

$('#reset').addEventListener('click', async () => {
  if (!confirm('Delete all references, the mood board and all sketches?')) return;
  S = await api('/api/reset', { method: 'POST' });
  Object.assign(ui, { refPicks: {}, merge: new Set(), recPicks: new Set(), arrangement: null });
  render();
});

refresh();
