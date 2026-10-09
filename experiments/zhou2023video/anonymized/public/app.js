// System X frontend. Process 1 = Taste tab (human_1 select), process 2 = Try-on tab (pipeline view).
const $ = (s) => document.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
};
async function api(url, opts = {}) {
  const init = { ...opts };
  if (opts.json) { init.body = JSON.stringify(opts.json); init.headers = { 'Content-Type': 'application/json' }; init.method ||= 'POST'; }
  const res = await fetch(url, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

const state = { meta: null, gallery: [], likes: new Set(), photos: [], photoId: null, r4: null, run: null, poll: null };

// ---------- tabs ----------
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === b.dataset.tab));
  if (b.dataset.tab === 'tryon') renderLikedStrip();
  if (b.dataset.tab === 'catalog') loadCatalog();
}));

// ---------- process 1: r1 gallery -> [human_1 select] -> r2 ----------
async function loadGallery() {
  const { items, likes } = await api('/api/gallery');
  state.gallery = items; state.likes = new Set(likes);
  renderTaste();
}
function renderTaste() {
  const grid = $('#gallery');
  grid.replaceChildren(...state.gallery.map((g) => h('div', {
    class: 'card' + (state.likes.has(g.id) ? ' selected' : ''),
    onclick: () => toggleLike(g.id),
    title: state.likes.has(g.id) ? 'Liked — click to remove' : 'Click to like',
  }, h('img', { src: g.url, alt: g.name }), h('span', { class: 'heart' }, '♥'), h('div', { class: 'cap' }, g.name))));
  $('#likeCount').textContent = state.likes.size;
}
async function toggleLike(id) {
  state.likes.has(id) ? state.likes.delete(id) : state.likes.add(id);
  renderTaste();
  const { likes } = await api('/api/likes', { method: 'PUT', json: { ids: [...state.likes] } });
  state.likes = new Set(likes);
}
$('#galleryUpload').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const fd = new FormData(); fd.append('image', f); fd.append('name', f.name.replace(/\.\w+$/, ''));
  await api('/api/gallery', { method: 'POST', body: fd });
  e.target.value = ''; loadGallery();
});

// ---------- catalog r5 ----------
async function loadCatalog() {
  const { items } = await api('/api/catalog');
  $('#catalogGrid').replaceChildren(...items.map((c) => h('div', { class: 'card', style: 'cursor:default' },
    h('img', { src: c.url, alt: c.name }),
    h('div', { class: 'cap' }, h('span', {}, c.name), h('span', { class: 'chip ' + c.palette }, c.palette)))));
}
$('#catalogForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('/api/catalog', { method: 'POST', body: new FormData(e.target) }); e.target.reset(); loadCatalog(); }
  catch (err) { alert(err.message); }
});

// ---------- process 2 inputs: r3, r4, r2 ----------
async function loadPhotos() {
  const { items } = await api('/api/photos');
  state.photos = items;
  if (!state.photoId && items.length) state.photoId = items[0].id;
  $('#photos').replaceChildren(...items.map((p) => h('img', {
    src: p.url, title: p.name, class: p.id === state.photoId ? 'selected' : '',
    onclick: () => { state.photoId = p.id; loadPhotos(); },
  })));
}
$('#photoUpload').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const fd = new FormData(); fd.append('image', f);
  const p = await api('/api/photos', { method: 'POST', body: fd });
  state.photoId = p.id; e.target.value = ''; loadPhotos();
});
function renderCategories() {
  $('#categories').replaceChildren(...state.meta.categories.map((c) => h('button', {
    class: c === state.r4 ? 'active' : '', onclick: () => { state.r4 = c; renderCategories(); },
  }, c)));
}
function renderLikedStrip() {
  const liked = state.gallery.filter((g) => state.likes.has(g.id));
  $('#likedStrip').replaceChildren(...(liked.length ? liked.map((g) => h('img', { src: g.url, title: g.name }))
    : [h('span', { class: 'empty' }, 'None yet — pick some in the Taste tab.')]));
}

$('#runBtn').addEventListener('click', async () => {
  $('#runError').textContent = '';
  if (!state.r4) { $('#runError').textContent = 'Choose a category (r4).'; return; }
  try {
    const run = await api('/api/runs', { json: { photoId: state.photoId, r4: state.r4 } });
    showRun(run);
  } catch (e) { $('#runError').textContent = e.message; }
});

// ---------- history ----------
async function loadHistory() {
  const { items } = await api('/api/runs');
  $('#history').replaceChildren(...items.map((r) => h('div', { class: 'h' + (state.run?.id === r.id ? ' current' : ''), onclick: async () => showRun(await api('/api/runs/' + r.id)) },
    h('img', { src: r.r16?.url || r.r3?.url || '' }),
    h('div', {}, h('div', {}, `${r.r4}${r.r9 ? ' · ' + r.r9.name : ''}`),
      h('div', { class: 'empty' }, new Date(r.createdAt).toLocaleString(), r.r17 ? (r.r17 === 'like' ? ' · 👍' : ' · 👎') : '')))));
}

// ---------- pipeline view ----------
const STEP_INFO = {
  'model_1 extract': 'style vectors of your photo (r6) and of each liked garment (r7)',
  'model_2 evaluate': 'palette verdict for you (r8)',
  'tool_1 match': 'catalog garment in your category and palette (r9)',
  'model_2 extract': 'garment landmarks (r10)',
  'model_3 extract': 'garment mask (r11)',
  'model_4 extract': 'body pose in your photo (r12)',
  'model_5 extract': 'body parts in your photo (r13)',
  'tool_2 select': 'source region on garment (r14) and target region on body (r15)',
  'tool_3 compose': 'try-on image (r16)',
  'human_2 evaluate': 'your verdict (r17)',
};

function showRun(run) {
  state.run = run;
  renderRun();
  loadHistory();
  clearInterval(state.poll);
  if (run.steps.some((s) => s.status === 'running' || s.status === 'pending')) {
    state.poll = setInterval(async () => {
      const r = await api('/api/runs/' + run.id).catch(() => null);
      if (!r || state.run?.id !== run.id) return;
      state.run = r; renderRun();
      if (!r.steps.some((s) => s.status === 'running' || s.status === 'pending')) { clearInterval(state.poll); loadHistory(); }
    }, 1500);
  }
  $('#runBtn').disabled = false;
}

function renderRun() {
  const run = state.run;
  const busy = run.steps.some((s) => s.status === 'running');
  $('#pipeline').replaceChildren(
    h('div', { class: 'step' }, h('header', {},
      h('span', { class: 'title' }, 'Inputs'),
      h('span', { class: 'what' }, `photo (r3) · category: ${run.r4} (r4) · ${run.r2.length} liked garments (r2) · catalog (r5)`))),
    ...run.steps.map((s, i) => {
      const [actor, op] = s.key.split(' ');
      const kind = actor.replace(/_\d+$/, '');
      let status;
      if (s.status === 'running') status = h('span', {}, h('span', { class: 'spinner' }), ' working…');
      else if (s.status === 'error') status = h('span', {}, 'failed', h('button', { onclick: () => retry(i) }, 'Retry'));
      else if (s.status === 'done' && kind !== 'human') status = h('span', {}, `${(s.ms / 1000).toFixed(1)}s`, !busy && kind === 'model' ? h('button', { title: 'Run this step again and recompute everything after it', onclick: () => retry(i) }, 'Regenerate') : null);
      else if (s.status === 'waiting') status = 'your turn';
      else status = s.status;
      return h('div', { class: 'step ' + s.status },
        h('header', {}, h('span', { class: 'num' }, i + 1), h('span', { class: 'actor ' + kind }, actor), h('span', { class: 'title' }, op),
          h('span', { class: 'what' }, STEP_INFO[s.key]), h('span', { class: 'status' }, status)),
        s.error ? h('div', { class: 'err' }, s.error) : null,
        s.status === 'done' || s.status === 'waiting' ? h('div', { class: 'body' }, ...renderStepBody(s.key, run)) : null);
    }));
}

async function retry(i) {
  try { showRun(await api(`/api/runs/${state.run.id}/retry`, { json: { step: i } })); }
  catch (e) { alert(e.message); }
}

function vecView(v) {
  return h('div', { class: 'vec' }, ...state.meta.styleDims.flatMap((d) => [
    h('span', {}, d), h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${Math.round(v[d] * 100)}%` })), h('span', {}, v[d].toFixed(2))]));
}

/** Draw an image with overlays. coords: 'norm' (0..1) or 'px' (image pixels). */
function overlay(url, width, draw, caption) {
  const c = h('canvas', { width, height: Math.round(width * 1.25) });
  const img = new Image();
  img.onload = () => {
    c.height = Math.round(width * img.naturalHeight / img.naturalWidth);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const N = ([x, y]) => [x * c.width, y * c.height];
    const P = ([x, y]) => [x * c.width / img.naturalWidth, y * c.height / img.naturalHeight];
    draw(ctx, { N, P, w: c.width, h: c.height });
  };
  img.src = url;
  return h('figure', {}, c, caption ? h('figcaption', {}, caption) : null);
}
function dot(ctx, [x, y], color, label) {
  ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.stroke();
  if (label) { ctx.font = '10px system-ui'; ctx.fillStyle = '#111'; ctx.fillText(label, x + 7, y - 5); }
}
function line(ctx, a, b, color, w = 3, dash) {
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash || []);
  ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); ctx.setLineDash([]);
}
function poly(ctx, pts, stroke, fill) {
  ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke();
}
function rect(ctx, [x0, y0, x1, y1], color, label, dash) {
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash || []); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
  if (label) { ctx.font = '10px system-ui'; ctx.fillStyle = color; ctx.fillText(label, x0 + 3, y0 + 11); }
}
const BONES = [['neck', 'left_shoulder'], ['neck', 'right_shoulder'], ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'], ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'], ['right_hip', 'right_knee'], ['right_knee', 'right_ankle']];
const PART_COLORS = { head: '#8e44ad', torso: '#c0392b', left_arm: '#2980b9', right_arm: '#16a085', left_leg: '#d35400', right_leg: '#7f8c8d' };

function renderStepBody(key, run) {
  switch (key) {
    case 'model_1 extract':
      return [h('div', { class: 'vecs' },
        h('div', { class: 'vecbox' }, h('img', { src: run.r3.url }), h('div', {}, h('b', {}, 'You (r6)'), vecView(run.r6))),
        ...run.r7.map((v) => { const g = run.r2.find((x) => x.id === v.id); return h('div', { class: 'vecbox' }, h('img', { src: g?.url }), h('div', {}, h('small', {}, g?.name + ' (r7)'), vecView(v.vector))); }))];
    case 'model_2 evaluate':
      return [h('div', {}, h('span', { class: 'chip big ' + run.r8 }, run.r8), h('p', {}, run.r8_rationale))];
    case 'tool_1 match':
      return [h('figure', {}, h('img', { src: run.r9.url, style: 'width:160px;border-radius:8px' })),
        h('div', {}, h('b', {}, run.r9.name), h('p', {}, 'category ', run.r9.category, ' · palette ', h('span', { class: 'chip ' + run.r9.palette }, run.r9.palette)),
          run.r9.exactPalette ? null : h('p', { class: 'error' }, `No ${run.r8} ${run.r4} in the catalog — closest item in the category shown.`))];
    case 'model_2 extract':
      return [overlay(run.r9.url, 200, (ctx, { N }) => {
        line(ctx, N(run.r10.left_anchor), N(run.r10.right_anchor), '#4a4fb0', 2, [4, 3]);
        line(ctx, N(run.r10.left_hem), N(run.r10.right_hem), '#4a4fb0', 2, [4, 3]);
        for (const [k, v] of Object.entries(run.r10)) dot(ctx, N(v), '#4a4fb0', k.replace('_', ' '));
      }, 'r10 landmarks on r9')];
    case 'model_3 extract':
      return [overlay(run.r9.url, 200, (ctx, { N }) => poly(ctx, run.r11.polygon.map(N), '#e0217f', '#e0217f33'), `r11 mask · ${run.r11.polygon.length} points`)];
    case 'model_4 extract':
      return [overlay(run.r3.url, 200, (ctx, { N }) => {
        for (const [a, b] of BONES) if (run.r12[a] && run.r12[b]) line(ctx, N(run.r12[a]), N(run.r12[b]), '#4a4fb0');
        for (const [k, v] of Object.entries(run.r12)) if (v) dot(ctx, N(v), '#e0217f');
      }, 'r12 pose on r3')];
    case 'model_5 extract':
      return [overlay(run.r3.url, 200, (ctx, { N }) => {
        for (const [k, b] of Object.entries(run.r13)) if (b) rect(ctx, [...N(b.slice(0, 2)), ...N(b.slice(2))], PART_COLORS[k], k.replace('_', ' '));
      }, 'r13 body parts on r3')];
    case 'tool_2 select':
      return [
        overlay(run.r9.url, 200, (ctx, { P }) => {
          poly(ctx, run.r14.polygon.map(P), '#3c7a5a', '#3c7a5a22');
          dot(ctx, P(run.r14.anchorL), '#3c7a5a', 'anchor'); dot(ctx, P(run.r14.anchorR), '#3c7a5a', 'anchor'); dot(ctx, P(run.r14.hem), '#b4561f', 'hem');
        }, 'r14 source region on r9'),
        overlay(run.r3.url, 200, (ctx, { P }) => {
          rect(ctx, [...P(run.r15.clip.slice(0, 2)), ...P(run.r15.clip.slice(2))], '#3c7a5a', 'clip', [4, 3]);
          line(ctx, P(run.r15.anchorL), P(run.r15.anchorR), '#3c7a5a');
          dot(ctx, P(run.r15.anchorL), '#3c7a5a', 'anchor'); dot(ctx, P(run.r15.anchorR), '#3c7a5a', 'anchor'); dot(ctx, P(run.r15.hem), '#b4561f', 'hem');
        }, 'r15 target region on r3')];
    case 'tool_3 compose':
      return [h('span', { class: 'empty' }, 'Composite created — review it below.')];
    case 'human_2 evaluate':
      return [h('div', { class: 'result' },
        h('figure', {}, h('img', { class: 'big', src: run.r16.url, alt: 'try-on' }), h('figcaption', {}, 'r16 try-on')),
        h('div', {},
          h('p', {}, h('b', {}, run.r9.name)),
          h('p', {}, 'Recommended palette for you: ', h('span', { class: 'chip ' + run.r8 }, run.r8)),
          h('figure', {}, h('img', { src: run.r3.url, style: 'width:120px;border-radius:8px' }), h('figcaption', {}, 'original photo (r3)')),
          h('p', {}, 'Would you wear this?'),
          h('div', { class: 'verdict' }, ...['like', 'dislike'].map((v) => h('button', {
            class: v + (run.r17 === v ? ' on' : ''),
            onclick: async () => { state.run = await api(`/api/runs/${run.id}/verdict`, { json: { verdict: v } }); renderRun(); loadHistory(); },
          }, v === 'like' ? '👍 Like' : '👎 Dislike')))))];
    default: return [];
  }
}

// ---------- boot ----------
state.meta = await api('/api/meta');
$('#catalogCat').replaceChildren(...state.meta.categories.map((c) => h('option', { value: c }, c)));
renderCategories();
await loadGallery();
await loadPhotos();
loadHistory();
