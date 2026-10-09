// Application wiring. Names follow the design's identifiers (without version suffixes).
import { CanvasEditor, SIZE, toCanvasEl, imageDataOf, dataUrlOf } from './canvas.js';
import { SourceViewer } from './viewer.js';
import { extractObject, extractTexture, extractPalette, crop, decompose, regionsToMask } from './imageops.js';

const $ = (s) => document.querySelector(s);
const state = {
  imageQuery: '',
  sourceImages: [], // source_images*
  uploads: [], // locally added images, searchable offline
  object: null, // object (HTMLCanvasElement)
  texture: null, // texture (HTMLCanvasElement)
  colors: [], // colors*
  color: '#2b2b2b', // color (selection)
  generated: [], // generated_image_1/2/3 cards
  canvasVersions: [], // canvas_1, canvas_2, canvas_3 …
};

const toast = (msg) => {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 3500);
};

// ---------------------------------------------------------------- canvas (processes 2–5, 10)
const editor = new CanvasEditor($('#canvas'), { onChange: syncCanvasUi });

function syncCanvasUi() {
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === editor.tool));
  $('#canvas').classList.toggle('move', editor.tool === 'move');
  const sel = editor.selected && editor.selected.type === 'image';
  $('#object-tools').hidden = !sel;
  const n = editor.regions.length;
  $('#region-count').textContent = `${n} region${n === 1 ? '' : 's'} to regenerate`;
  $('#inpaint').disabled = n === 0;
  $('#regions-clear').disabled = n === 0;
}

document.querySelectorAll('#tools [data-tool]').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.tool === 'texture' && !editor.texture) return toast('Extract a texture from a source image first');
    editor.tool = b.dataset.tool;
    syncCanvasUi();
  }),
);
$('#brush-size').addEventListener('input', (e) => (editor.size = Number(e.target.value)));
$('#undo').addEventListener('click', () => editor.undo());
$('#clear').addEventListener('click', () => editor.clear());
$('#obj-tint').addEventListener('click', () => editor.tintSelected(state.color));
$('#obj-untint').addEventListener('click', () => editor.tintSelected(null));
$('#obj-up').addEventListener('click', () => editor.reorderSelected(1));
$('#obj-down').addEventListener('click', () => editor.reorderSelected(-1));
$('#obj-delete').addEventListener('click', () => editor.deleteSelected());
$('#regions-clear').addEventListener('click', () => editor.clearRegions());
document.addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
    e.preventDefault();
    editor.undo();
  } else if (e.key === 'Delete' || e.key === 'Backspace') editor.deleteSelected();
});

// canvas versions: kept so earlier canvases can be compared and restored
function saveVersion(label) {
  const n = state.canvasVersions.length + 1;
  state.canvasVersions.push({ label: label || `canvas_${n}`, items: editor.snapshot(), thumb: editor.flatten().toDataURL() });
  renderVersions();
}
function renderVersions() {
  const strip = $('#versions');
  strip.innerHTML = '';
  state.canvasVersions.forEach((v) => {
    const f = document.createElement('figure');
    f.title = 'Restore this version';
    f.innerHTML = `<img src="${v.thumb}" alt=""><figcaption>${v.label}</figcaption>`;
    f.addEventListener('click', () => editor.restore(v.items));
    strip.appendChild(f);
  });
}
$('#save-version').addEventListener('click', () => saveVersion());

// ---------------------------------------------------------------- process 1: image_query -> [tool_3 match] -> source_images*
const proxied = (url) => `/api/image?url=${encodeURIComponent(url)}`;

$('#search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  state.imageQuery = $('#image-query').value.trim();
  if (!state.imageQuery) return;
  const status = $('#search-status');
  status.textContent = 'Searching…';
  const words = state.imageQuery.toLowerCase().split(/\s+/);
  const local = state.uploads.filter((u) => words.some((w) => u.title.toLowerCase().includes(w)));
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(state.imageQuery)}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    const remote = json.results.map((r) => ({ ...r, src: proxied(r.url), thumb: proxied(r.thumbnail) }));
    state.sourceImages = [...local, ...remote];
    status.textContent = `${remote.length} results from Openverse${local.length ? `, ${local.length} from your uploads` : ''}`;
  } catch (err) {
    state.sourceImages = local.length ? local : state.uploads;
    status.textContent = `Online search unavailable (${err.message}); showing your uploads.`;
  }
  renderSources();
});

$('#upload').addEventListener('change', async (e) => {
  for (const file of e.target.files) {
    const src = await new Promise((ok) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.readAsDataURL(file);
    });
    const item = { id: `up-${Date.now()}-${file.name}`, title: file.name, src, thumb: src, credit: 'your upload' };
    state.uploads.push(item);
    state.sourceImages.unshift(item);
  }
  e.target.value = '';
  renderSources();
});

function renderSources() {
  const grid = $('#sources');
  grid.innerHTML = '';
  for (const s of state.sourceImages) {
    const img = document.createElement('img');
    img.src = s.thumb;
    img.alt = img.title = s.title;
    img.loading = 'lazy';
    img.onerror = () => img.remove();
    img.addEventListener('click', () => openSource(s, img));
    grid.appendChild(img);
  }
}

// ---------------------------------------------------------------- processes 2–4: select regions in a source image, extract
const viewer = new SourceViewer($('#viewer'), { onRegion: onSourceRegion });

function openSource(s, thumbEl) {
  document.querySelectorAll('#sources img').forEach((i) => i.classList.toggle('on', i === thumbEl));
  $('#viewer-wrap').hidden = false;
  $('#viewer-title').textContent = s.title.slice(0, 50);
  $('#viewer-credit').textContent = s.credit || '';
  const img = new Image();
  img.onload = () => {
    try {
      viewer.load(img);
    } catch {
      toast('Cannot read this image’s pixels');
    }
  };
  img.onerror = () => toast('Could not load the full image; try another');
  img.src = s.src;
}
$('#viewer-close').addEventListener('click', () => ($('#viewer-wrap').hidden = true));
document.querySelectorAll('#viewer-modes button').forEach((b) =>
  b.addEventListener('click', () => {
    viewer.mode = b.dataset.mode;
    document.querySelectorAll('#viewer-modes button').forEach((x) => x.classList.toggle('on', x === b));
  }),
);

function onSourceRegion(region, pixels) {
  try {
    if (region.mode === 'object') {
      // object_region -> [tool_1 extract] -> object
      state.object = toCanvasEl(extractObject(pixels, region.points));
      showInSlot('#object-slot', state.object, true);
      $('#place-object').disabled = false;
    } else if (region.mode === 'color') {
      // color_region -> [tool_2 extract] -> colors*
      state.colors = extractPalette(crop(pixels, region), 6);
      renderPalette();
    } else {
      // texture_region -> [tool_1 extract] -> texture
      state.texture = toCanvasEl(extractTexture(pixels, region));
      editor.texture = state.texture;
      showInSlot('#texture-slot', state.texture, false);
      editor.tool = 'texture';
      syncCanvasUi();
      toast('Texture ready — paint it on the canvas with the Texture brush');
    }
  } catch (err) {
    toast(err.message);
  }
}

function showInSlot(sel, canvasEl, draggable) {
  const slot = $(sel);
  slot.classList.remove('empty');
  slot.innerHTML = '';
  const img = new Image();
  img.src = canvasEl.toDataURL();
  if (draggable) {
    img.draggable = true;
    img.title = 'Drag onto the canvas';
    img.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/x-object', '1'));
  }
  slot.appendChild(img);
}

// human compose: place the object on the canvas (button or drag-and-drop)
$('#place-object').addEventListener('click', () => state.object && editor.addObject(state.object));
const drop = $('#canvas-drop');
drop.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('text/x-object')) {
    e.preventDefault();
    drop.classList.add('drop');
  }
});
drop.addEventListener('dragleave', () => drop.classList.remove('drop'));
drop.addEventListener('drop', (e) => {
  drop.classList.remove('drop');
  if (!state.object || !e.dataTransfer.types.includes('text/x-object')) return;
  e.preventDefault();
  const r = $('#canvas').getBoundingClientRect();
  editor.addObject(state.object, { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE });
});

// colors* -> [human select] -> color -> [human modify] canvas
function renderPalette() {
  const p = $('#palette');
  p.innerHTML = '';
  if (!state.colors.length) return (p.innerHTML = '<span class="hint">No colours found</span>');
  for (const c of state.colors) {
    const s = document.createElement('div');
    s.className = 'swatch' + (c.hex === state.color ? ' on' : '');
    s.style.background = c.hex;
    s.title = `${c.hex} (${Math.round(c.share * 100)}%)`;
    s.innerHTML = `<span>${Math.round(c.share * 100)}%</span>`;
    s.addEventListener('click', () => selectColor(c.hex));
    p.appendChild(s);
  }
}
function selectColor(hex) {
  state.color = hex;
  editor.color = hex;
  $('#color').value = hex;
  if (editor.tool !== 'brush' && editor.tool !== 'move') editor.tool = 'brush';
  syncCanvasUi();
  renderPalette();
}
$('#color').addEventListener('input', (e) => selectColor(e.target.value));

// ---------------------------------------------------------------- processes 7, 8, 9: decompose, generate, modify
function showControls(controls) {
  const box = $('#controls');
  box.innerHTML = '';
  for (const [name, img] of Object.entries(controls)) {
    const f = document.createElement('figure');
    f.innerHTML = `<img src="${dataUrlOf(img)}" alt=""><figcaption>${name}</figcaption>`;
    box.appendChild(f);
  }
}

function svgToCanvas(svg) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(toCanvasEl(img, SIZE, SIZE));
    img.onerror = () => fail(new Error('the generated SVG could not be rendered'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `request failed (${res.status})`);
  return json;
}

/** Runs one generative request and manages its card through pending → done / error, with regenerate. */
async function runGeneration(card, job) {
  card.status = 'pending';
  card.error = null;
  card.started = Date.now();
  renderGallery();
  try {
    const { svg } = await postJson(job.url, job.body);
    let out = await svgToCanvas(svg);
    if (job.post) out = job.post(out);
    card.canvas = out;
    card.svg = svg;
    card.status = 'done';
  } catch (err) {
    card.status = 'error';
    card.error = err.message;
  }
  renderGallery();
}

function newCard(process, label, job, extra = {}) {
  const n = state.generated.filter((g) => g.process === process).length + 1;
  const card = { id: crypto.randomUUID(), process, label: `${label} #${n}`, job, ...extra };
  state.generated.unshift(card);
  runGeneration(card, job);
}

// process 7: canvas -> [tool_1 decompose] -> image_input + color_control + edge_control + softedge_control -> [model generate]~
$('#gen-canvas').addEventListener('click', () => {
  const flat = imageDataOf(editor.flatten());
  const c = decompose(flat, { withImage: true, withSoftEdge: true });
  showControls(c);
  const body = { mode: 'canvas' };
  for (const [k, v] of Object.entries(c)) body[k] = dataUrlOf(v);
  newCard('generated_image_1', 'From canvas', { url: '/api/generate', body }, { reusable: true });
});

// process 9: canvas + text_prompt -> [tool_1 decompose] -> color_control + edge_control -> [model generate]~
$('#gen-prompt').addEventListener('click', () => {
  const text_prompt = $('#text-prompt').value.trim(); // process 6: human specify
  if (!text_prompt) return toast('Write a text prompt first');
  const flat = imageDataOf(editor.flatten());
  const c = decompose(flat, { withImage: false, withSoftEdge: false });
  showControls(c);
  const body = { mode: 'prompt', text_prompt, color_control: dataUrlOf(c.color_control), edge_control: dataUrlOf(c.edge_control) };
  newCard('generated_image_3', `Prompt: “${text_prompt.slice(0, 40)}”`, { url: '/api/generate', body });
});

// process 8: generation_regions -> [tool_1 translate] -> mask -> [model modify]~
$('#inpaint').addEventListener('click', () => {
  if (!editor.regions.length) return toast('Draw regions on the canvas with the Region tool');
  const flatEl = editor.flatten();
  const mask = regionsToMask(SIZE, SIZE, editor.regions);
  const maskEl = toCanvasEl(mask);
  showControls({ canvas: flatEl, mask });
  const body = { canvas: flatEl.toDataURL('image/png'), mask: maskEl.toDataURL('image/png') };
  // keep the canvas outside the mask; use model output only inside (feathered) mask
  const post = (gen) => {
    const soft = document.createElement('canvas');
    soft.width = soft.height = SIZE;
    const sctx = soft.getContext('2d');
    sctx.filter = 'blur(4px)';
    sctx.drawImage(maskEl, 0, 0);
    const lum = sctx.getImageData(0, 0, SIZE, SIZE);
    for (let i = 0; i < lum.data.length; i += 4) lum.data[i + 3] = lum.data[i];
    sctx.putImageData(lum, 0, 0);
    const inside = toCanvasEl(gen);
    const ictx = inside.getContext('2d');
    ictx.globalCompositeOperation = 'destination-in';
    ictx.drawImage(soft, 0, 0);
    const out = toCanvasEl(flatEl);
    out.getContext('2d').drawImage(inside, 0, 0);
    return out;
  };
  newCard('generated_image_2', `Regions (${editor.regions.length})`, { url: '/api/inpaint', body, post });
});

function renderGallery() {
  const g = $('#gallery');
  g.innerHTML = '';
  if (!state.generated.length) return (g.innerHTML = '<span class="hint">Generated images appear here</span>');
  for (const card of state.generated) {
    const el = document.createElement('div');
    el.className = `card ${card.status}`;
    const meta = `<div class="meta">${card.process} · ${escapeHtml(card.label)}</div>`;
    if (card.status === 'pending') {
      el.innerHTML = `<div class="ph"><div class="spinner"></div><span>Generating… (can take a minute)</span></div>${meta}`;
    } else if (card.status === 'error') {
      el.innerHTML = `<div class="ph">⚠ ${escapeHtml(card.error)}</div>${meta}<div class="actions"><button data-a="regen">Retry</button><button data-a="remove">Remove</button></div>`;
    } else {
      el.innerHTML = `<img alt="">${meta}<div class="actions">
        ${card.reusable ? '<button data-a="reuse" title="Turn this image into a new canvas to keep editing">Use as canvas</button>' : ''}
        <button data-a="regen">Regenerate</button><button data-a="download">Download</button><button data-a="remove">Remove</button></div>`;
      el.querySelector('img').src = card.canvas.toDataURL();
      el.querySelector('img').addEventListener('click', () => lightbox(card.canvas.toDataURL()));
    }
    el.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => cardAction(card, b.dataset.a)));
    g.appendChild(el);
  }
}

function cardAction(card, action) {
  if (action === 'regen') {
    // regenerate with the same inputs as a new candidate; keep the old one for comparison
    if (card.status === 'error') return runGeneration(card, card.job);
    return newCard(card.process, card.label.replace(/ #\d+$/, ''), card.job, { reusable: card.reusable });
  }
  if (action === 'remove') {
    state.generated = state.generated.filter((c) => c !== card);
    return renderGallery();
  }
  if (action === 'download') {
    const a = document.createElement('a');
    a.href = card.canvas.toDataURL('image/png');
    a.download = `${card.process}.png`;
    return a.click();
  }
  if (action === 'reuse') {
    // process 10: generated_image_1 -> [human select] image_to_reuse -> [tool_1 translate] -> canvas_2 -> [human modify] -> canvas_3
    if (!state.canvasVersions.length) saveVersion();
    editor.fromImage(card.canvas);
    saveVersion(`canvas_${state.canvasVersions.length + 1} (from ${card.label})`);
    editor.tool = 'brush';
    syncCanvasUi();
    toast('Generated image is now the canvas — keep editing');
  }
}

function lightbox(src) {
  const d = document.createElement('div');
  d.className = 'lightbox';
  d.innerHTML = `<img src="${src}" alt="">`;
  d.addEventListener('click', () => d.remove());
  document.body.appendChild(d);
}
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// tick the pending timers so long generations show progress
setInterval(() => {
  document.querySelectorAll('.card.pending .ph span').forEach((s, i) => {
    const card = state.generated.filter((c) => c.status === 'pending')[i];
    if (card) s.textContent = `Generating… ${Math.round((Date.now() - card.started) / 1000)}s`;
  });
}, 1000);

syncCanvasUi();
