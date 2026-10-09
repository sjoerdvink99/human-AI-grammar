// Frontend for System X. State names follow the design identifiers:
// r1 referenceImage, r2 layout, r3 regions, r4 brief, r5 settings, r6 keywords,
// r7 expansions, r8 prompts, r9 images, r10 selection.
const $ = (id) => document.getElementById(id);
const COLORS = ['#e8590c', '#2f9e44', '#1c7ed6', '#ae3ec9', '#f08c00', '#0c8599', '#d6336c', '#5c940d', '#4263eb', '#868e96'];
const STAGE_TEXT = {
  'extracting-layout': 'model_1 · extracting object layout…',
  'extracting-regions': 'model_2 · extracting regions…',
  expanding: 'model_3 · expanding the brief…',
  generating: 'model_4 · generating variations…',
};

let session = null;
let keywords = [];            // r6 (editable copy)
let newKeywords = new Set();  // keywords just added by [tool expand]
let structureStrength = 'balanced';
let selectedImageId = null;   // r10 in progress
let pollTimer = null;

const busy = () => session && !['idle', 'ready', 'error'].includes(session.status.stage);

// ---------------------------------------------------------------- r1 upload (starts process 1)
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve({ dataUrl: reader.result, width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function upload(file) {
  if (!file || !file.type.startsWith('image/')) return;
  if (busy() && !confirm('A step is still running. Start over with a new image?')) return;
  const { dataUrl, width, height } = await readImage(file);
  const res = await api('/api/session', { imageDataUrl: dataUrl, width, height });
  if (!res) return;
  keywords = []; newKeywords.clear(); selectedImageId = null;
  history.replaceState(null, '', `#${res.id}`);
  setSession(res);
}

$('file').addEventListener('change', (e) => upload(e.target.files[0]));
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files[0]); });
$('retryExtract').addEventListener('click', async () => setSession(await api(`/api/session/${session.id}/retry-extract`, {})));

// ---------------------------------------------------------------- API + polling
async function api(url, body) {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { showStatus(json.error || `Request failed (${res.status})`, true); return null; }
  return json;
}

function setSession(s) {
  if (!s) return;
  session = s;
  render();
  clearTimeout(pollTimer);
  if (busy()) pollTimer = setTimeout(async () => setSession(await api(`/api/session/${session.id}`)), 1500);
}

function showStatus(text, err = false, spin = false) {
  const el = $('status');
  el.className = 'status' + (err ? ' err' : '');
  el.innerHTML = (spin ? '<span class="spin"></span>' : '') + escapeHtml(text);
}

// ---------------------------------------------------------------- render
function render() {
  const s = session;
  const st = s.status;
  if (busy()) showStatus(STAGE_TEXT[st.stage] || st.stage, false, true);
  else if (st.stage === 'error') showStatus(`Error: ${st.error}`, true);
  else showStatus(s.rounds.length ? `Round ${s.rounds.length} ready` : s.layout ? 'Structure ready' : '');

  renderReference();
  renderInstructionsState();
  renderGallery();
  renderHistory();
}

function renderReference() {
  const s = session;
  $('dropText').textContent = 'Replace reference image';
  $('refView').hidden = false;
  if ($('refImg').getAttribute('src') !== s.referenceImage.url) $('refImg').src = s.referenceImage.url;
  $('overlayToggles').hidden = !s.layout;
  $('retryExtract').hidden = !(s.status.stage === 'error' && (!s.layout || !s.regions));
  drawOverlay();
  const list = $('structureList');
  list.innerHTML = '';
  (s.layout || []).forEach((o, i) => {
    const li = document.createElement('li');
    li.textContent = o.label; li.style.color = li.style.borderColor = COLORS[i % COLORS.length];
    list.append(li);
  });
  (s.regions || []).forEach((r) => {
    const li = document.createElement('li');
    li.textContent = `▧ ${r.label}`; li.style.color = li.style.borderColor = '#666';
    list.append(li);
  });
}

function drawOverlay() {
  const s = session;
  const svg = $('overlay');
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';
  $('refImg').classList.toggle('hidden', !$('showImage').checked);
  if ($('showRegions').checked) {
    (s.regions || []).forEach((r, i) => {
      const p = document.createElementNS(ns, 'polygon');
      p.setAttribute('points', r.points.map(([x, y]) => `${x},${y}`).join(' '));
      p.setAttribute('fill', `hsla(${(i * 67) % 360},60%,55%,0.28)`);
      p.setAttribute('stroke', '#fff'); p.setAttribute('stroke-width', '0.004');
      p.setAttribute('vector-effect', 'non-scaling-stroke');
      const t = document.createElementNS(ns, 'title'); t.textContent = r.label; p.append(t);
      svg.append(p);
    });
  }
  if ($('showLayout').checked) {
    (s.layout || []).forEach((o, i) => {
      const r = document.createElementNS(ns, 'rect');
      Object.entries({ x: o.x, y: o.y, width: o.w, height: o.h }).forEach(([k, v]) => r.setAttribute(k, v));
      r.setAttribute('fill', 'none'); r.setAttribute('stroke', COLORS[i % COLORS.length]);
      r.setAttribute('stroke-width', '2'); r.setAttribute('vector-effect', 'non-scaling-stroke');
      const t = document.createElementNS(ns, 'title'); t.textContent = o.label; r.append(t);
      svg.append(r);
    });
  }
}
['showLayout', 'showRegions', 'showImage'].forEach((id) => $(id).addEventListener('change', () => session && drawOverlay()));

// ---------------------------------------------------------------- r4 / r5 / r6 instructions ([human modify])
function renderInstructionsState() {
  const s = session;
  const ready = s.layout && s.regions && !busy();
  $('generate').disabled = !ready;
  $('generate').textContent = s.rounds.length ? `Generate round ${s.rounds.length + 1}` : 'Generate';
  $('genHint').textContent = !s.layout || !s.regions
    ? 'Waiting for structure extraction…'
    : busy() ? 'Generating…'
    : s.rounds.length ? 'Pick a variation you like, add its keywords, edit the brief or settings, and generate again.'
    : 'Write a brief, then generate.';
  if (!$('brief').value && s.brief) $('brief').value = s.brief;
  if (s.settings && !$('generate').dataset.loaded) {
    $('variations').value = s.settings.variations;
    $('style').value = s.settings.style; $('palette').value = s.settings.palette; $('mood').value = s.settings.mood;
    setStrength(s.settings.structureStrength);
    $('generate').dataset.loaded = '1';
  }
  if (!keywords.length && s.keywords.length) keywords = [...s.keywords];
  renderKeywords();
}

function setStrength(v) {
  structureStrength = v;
  document.querySelectorAll('#structureStrength button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
}
document.querySelectorAll('#structureStrength button').forEach((b) => b.addEventListener('click', () => setStrength(b.dataset.v)));

function renderKeywords() {
  const box = $('keywords');
  box.innerHTML = '';
  if (!keywords.length) box.innerHTML = '<span class="muted">No keywords yet.</span>';
  keywords.forEach((k) => {
    const chip = document.createElement('span');
    chip.className = 'chip' + (newKeywords.has(k) ? ' new' : '');
    chip.textContent = k;
    const x = document.createElement('button');
    x.type = 'button'; x.title = 'Remove'; x.textContent = '×';
    x.onclick = () => { keywords = keywords.filter((w) => w !== k); renderKeywords(); };
    chip.append(x);
    box.append(chip);
  });
}
$('kwForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('kwInput').value.trim();
  if (v && !keywords.some((k) => k.toLowerCase() === v.toLowerCase())) keywords.push(v);
  $('kwInput').value = '';
  renderKeywords();
});

// Process 2 / loop of process 3: send r4, r5, r6 and run model_3 -> tool compose -> model_4
$('generate').addEventListener('click', async () => {
  const brief = $('brief').value.trim();
  if (!brief) { showStatus('Write a design brief first.', true); $('brief').focus(); return; }
  const settings = {
    variations: Number($('variations').value), style: $('style').value, palette: $('palette').value,
    mood: $('mood').value, structureStrength,
  };
  selectedImageId = null; newKeywords.clear();
  setSession(await api(`/api/session/${session.id}/generate`, { brief, settings, keywords }));
});

// ---------------------------------------------------------------- r9 gallery + r10 selection
const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const aspect = () => (session.referenceImage.width && session.referenceImage.height
  ? session.referenceImage.width / session.referenceImage.height : 1);

function renderGallery() {
  const s = session;
  const round = s.rounds[s.rounds.length - 1];
  const g = $('gallery');
  $('roundLabel').textContent = round ? `· round ${round.n}` : '';
  if (!round) { g.innerHTML = '<p class="muted">Generated variations appear here.</p>'; $('selectionPanel').hidden = true; return; }
  if (!round.images.length) {
    g.innerHTML = s.status.stage === 'error' ? '<p class="muted">This round failed. Adjust and generate again.</p>'
      : '<p class="muted">Expanding the brief into prompts…</p>';
    $('selectionPanel').hidden = true;
    return;
  }
  g.innerHTML = '';
  g.style.setProperty('--ar', aspect());
  round.images.forEach((im) => {
    const card = document.createElement('div');
    card.className = 'card' + (im.id === selectedImageId ? ' selected' : '');
    const box = document.createElement('div');
    box.className = 'img ' + (im.status === 'done' ? '' : im.status);
    if (im.status === 'done') {
      const img = document.createElement('img');
      img.src = svgUrl(im.svg); img.alt = `variation ${im.promptIndex + 1}`;
      box.append(img);
      box.onclick = () => zoom(im.svg);
    } else box.textContent = im.status === 'error' ? `Failed: ${im.error}` : 'rendering…';
    const body = document.createElement('div');
    body.className = 'body';
    body.innerHTML = `<details><summary>Variation ${im.promptIndex + 1} · prompt</summary>
      <p><b>Expansion (model_3):</b> ${escapeHtml(round.expansions[im.promptIndex])}</p>
      <p><b>Composed prompt:</b> ${escapeHtml(round.prompts[im.promptIndex])}</p></details>`;
    if (im.status === 'done') {
      const pick = document.createElement('button');
      pick.className = 'secondary pick';
      pick.textContent = im.id === selectedImageId ? 'Selected' : 'Select';
      pick.onclick = () => { selectedImageId = im.id; renderGallery(); };
      body.append(pick);
    }
    card.append(box, body);
    g.append(card);
  });
  renderSelectionPanel(round);
}

function renderSelectionPanel(round) {
  const panel = $('selectionPanel');
  const im = round.images.find((i) => i.id === selectedImageId);
  if (!im) { panel.hidden = true; return; }
  panel.hidden = false;
  const cands = (im.candidateKeywords || []).filter((c) => !keywords.some((k) => k.toLowerCase() === c.toLowerCase()));
  panel.innerHTML = `<b>Selected variation ${im.promptIndex + 1}.</b> Tick what you like about it and add it to your keywords:
    <div class="cands">${cands.map((c, i) => `<label><input type="checkbox" data-i="${i}" checked />${escapeHtml(c)}</label>`).join('') || '<span class="muted">All of its phrases are already keywords.</span>'}</div>`;
  const btn = document.createElement('button');
  btn.className = 'secondary'; btn.textContent = 'Add to keywords';
  btn.disabled = !cands.length;
  btn.onclick = async () => {
    const chosen = [...panel.querySelectorAll('input:checked')].map((c) => cands[Number(c.dataset.i)]);
    // r10 -> [tool expand] -> r6_2
    const res = await api(`/api/session/${session.id}/select`, { imageId: im.id, keywords: chosen, currentKeywords: keywords });
    if (!res) return;
    chosen.forEach((k) => newKeywords.add(k));
    keywords = [...res.keywords];
    session = res;
    renderKeywords();
    renderSelectionPanel(round);
    showStatus(`Added ${chosen.length} keyword(s). Edit the brief or settings, then generate the next round.`);
    $('brief').focus();
  };
  panel.append(btn);
}

function renderHistory() {
  const h = $('history');
  const past = session.rounds.slice(0, -1).reverse();
  if (!past.length) { h.innerHTML = '<p class="muted">None yet.</p>'; return; }
  h.innerHTML = '';
  past.forEach((r) => {
    const d = document.createElement('details');
    d.innerHTML = `<summary>Round ${r.n} — ${escapeHtml(r.brief.slice(0, 70))}${r.brief.length > 70 ? '…' : ''}</summary>
      <dl><dt>Brief</dt><dd>${escapeHtml(r.brief)}</dd>
      <dt>Settings</dt><dd>${escapeHtml(Object.entries(r.settings).filter(([, v]) => v !== '').map(([k, v]) => `${k}: ${v}`).join(' · '))}</dd>
      <dt>Keywords</dt><dd>${escapeHtml(r.keywords.join(', ') || '—')}</dd></dl>`;
    const thumbs = document.createElement('div');
    thumbs.className = 'thumbs';
    r.images.filter((i) => i.status === 'done').forEach((i) => {
      const img = document.createElement('img');
      img.src = svgUrl(i.svg); img.title = r.prompts[i.promptIndex]; img.onclick = () => zoom(i.svg);
      thumbs.append(img);
    });
    const restore = document.createElement('button');
    restore.className = 'secondary'; restore.textContent = 'Load these instructions';
    restore.onclick = () => {
      $('brief').value = r.brief; $('variations').value = r.settings.variations;
      $('style').value = r.settings.style; $('palette').value = r.settings.palette; $('mood').value = r.settings.mood;
      setStrength(r.settings.structureStrength); keywords = [...r.keywords]; newKeywords.clear(); renderKeywords();
    };
    d.append(thumbs, restore);
    h.append(d);
  });
}

function zoom(svg) { $('zoomImg').src = svgUrl(svg); $('zoom').showModal(); }
function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Resume a session from the URL hash.
if (location.hash.length > 1) api(`/api/session/${location.hash.slice(1)}`).then((s) => s && setSession(s));
