import './style.css';
import { api } from './api';
import { Paper, PAPER } from './paper';
import { generateMandala } from './mandala';
import { toCanvas, createImage, type RGBAImage } from './image';
import { capturePaper, captureFromFile } from './tools/capture';
import { processImage } from './tools/process';
import { extractPieces, type Extraction, type UsedColor } from './tools/extract';
import { composeSegments, type Segment } from './tools/compose';
import { selectPalettes, type AiPalette } from './tools/palettes';
import { colorize, type CompletedMandala } from './tools/colorize';
import { decomposeLayers, selectLayer, LAYER_COUNT, type Layer } from './tools/layers';
import { buildProjection, project, type ProjectedView } from './tools/projector';
import type { ColorEmbedding, SuggestedColor } from '../shared/types';
import { hexToRgb, rgbToHex } from '../shared/color';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

// ---------- application state, named after the design's identifiers ----------
interface Round {
  capture: RGBAImage;             // capture_1
  processedImage: RGBAImage;      // processed_image_1
  extraction: Extraction;         // pieces_1* (+ label map)
  usedColors: UsedColor[];        // used_colors_1*
  segments: Segment[];            // segments_1*
  suggestedColors: SuggestedColor[]; // suggested_colors_1*
  aiPalettes: AiPalette[];        // ai_palettes_1*
  completedMandalas: CompletedMandala[]; // completed_mandalas_1*
}
type LayerChoice = { mode: 'full' | 'layer'; layer: number }; // layer_choice_1
const state = {
  colorEmbedding: null as ColorEmbedding | null, // color_embedding_1
  mandalaSeed: 7,                                 // mandala_1
  round: null as Round | null,
  roundCount: 0,
  completionChoice: 0,                            // completion_choice_1
  layerChoice: { mode: 'full', layer: 0 } as LayerChoice,
  layers: null as { forCompletion: number; layers: Layer[] } | null, // layers_1*
  projectedView: null as ProjectedView | null,    // projected_view
  projectorOn: true,
  busy: false,
};

// ---------- layout ----------
document.querySelector('#app')!.innerHTML = `
<header>
  <h1>Mandala Envisioner</h1>
  <span class="sub">colour part of the mandala, press <b>Suggest</b> on the keypad, and see completed versions projected on the paper</span>
</header>
<main>
  <section class="left">
    <div class="toolbar">
      <div class="tools">
        <button data-tool="fill" class="on" title="Fill a region">🪣 Fill</button>
        <button data-tool="pencil" title="Colour pencil">✏️ Pencil</button>
        <button data-tool="eraser" title="Eraser">🩹 Eraser</button>
        <input type="range" id="size" min="4" max="40" value="14" title="Pencil size">
      </div>
      <div class="pencils" id="pencils"></div>
    </div>
    <div id="paper-host"></div>
    <div class="paper-actions">
      <button id="new-mandala">New mandala</button>
      <button id="clear">Clear colouring</button>
      <label class="file">Use photo of a paper mandala<input type="file" id="photo" accept="image/*"></label>
      <span id="paper-status" class="muted"></span>
    </div>
  </section>
  <section class="right">
    <div class="card keypad-card">
      <h2>Keypad</h2>
      <div class="keypad">
        <button class="key suggest" data-key="suggest">● Suggest<small>S</small></button>
        <button class="key" data-key="prev">◀<small>←</small></button>
        <button class="key" data-key="next">▶<small>→</small></button>
        <button class="key" data-key="full">Full<small>F</small></button>
        <button class="key" data-key="layer">Layer<small>L</small></button>
        <button class="key" data-key="up">▲ out<small>↑</small></button>
        <button class="key" data-key="down">▼ in<small>↓</small></button>
        <button class="key" data-key="hide">Projector<small>H</small></button>
      </div>
      <div id="view-status" class="view-status"></div>
    </div>
    <div class="card">
      <h2>Projector output</h2>
      <canvas id="monitor" width="240" height="240"></canvas>
      <div id="versions" class="versions"></div>
    </div>
    <div class="card">
      <h2>Pipeline <span id="round" class="muted"></span></h2>
      <ol id="steps" class="steps"></ol>
      <div id="inspector" class="inspector"></div>
    </div>
    <div class="card">
      <h2>Colour embedding <span class="muted">(process 1, offline)</span></h2>
      <div id="embedding"></div>
    </div>
  </section>
</main>`;

const paper = new Paper($('#paper-host'));
const monitor = $<HTMLCanvasElement>('#monitor');

// ---------- pencils & tools ----------
const PENCILS = ['#d62828', '#f77f00', '#fcbf49', '#ffe66d', '#a7c957', '#2a9d8f', '#219ebc', '#3a86ff', '#023e8a', '#7209b7',
  '#c77dff', '#ff8fab', '#f4a261', '#8d5524', '#606c38', '#b5e48c', '#90e0ef', '#e5e5e5', '#6c757d', '#3d405b'];
function renderPencils() {
  const host = $('#pencils');
  host.innerHTML = PENCILS.map((c) => `<button class="pencil${c === paper.pencilColor ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('') +
    `<input type="color" id="custom" value="${paper.pencilColor}" title="Any colour">`;
  host.querySelectorAll<HTMLButtonElement>('.pencil').forEach((b) => (b.onclick = () => { paper.pencilColor = b.dataset.c!; renderPencils(); }));
  $<HTMLInputElement>('#custom').oninput = (e) => { paper.pencilColor = (e.target as HTMLInputElement).value; };
}
paper.pencilColor = PENCILS[5];
renderPencils();
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => {
  paper.tool = b.dataset.tool as typeof paper.tool;
  document.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x === b));
}));
$<HTMLInputElement>('#size').oninput = (e) => (paper.pencilSize = +(e.target as HTMLInputElement).value);

// [human modify] -> sketch_1: colouring the paper closes the loop of process 2
paper.onChange = () => {
  if (state.round) $('#paper-status').textContent = 'Keep colouring — press Suggest again for new completions.';
};
$('#new-mandala').onclick = () => { state.mandalaSeed = (Math.random() * 1e9) | 0; resetRound(); paper.printMandala(generateMandala(state.mandalaSeed)); };
$('#clear').onclick = () => paper.clearColoring();
$<HTMLInputElement>('#photo').onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  const img = processImage(await captureFromFile(f), PAPER);
  resetRound();
  paper.usePhoto(img);
  $('#paper-status').textContent = 'Using your photo as the paper (colour on it digitally, or upload a new photo after colouring).';
};
paper.printMandala(generateMandala(state.mandalaSeed));

// ---------- process 2: envision and continue colouring ----------
const STEPS = [
  ['request', '[human specify] request'],
  ['capture', '[tool_1 translate] capture'],
  ['process', '[tool_2 modify] processed image'],
  ['extract', '[tool_2 extract] pieces + used colours'],
  ['compose', '[tool_2 compose] segments'],
  ['match', '[model match] suggested colours'],
  ['palettes', '[tool_2 select] AI palettes'],
  ['colorize', '[tool_2 modify] completed mandalas'],
  ['project', '[tool_3 execute] projected view'],
] as const;
type StepKey = (typeof STEPS)[number][0];
const stepState: Partial<Record<StepKey, 'run' | 'done' | 'err'>> = {};
function renderSteps(err?: string) {
  $('#steps').innerHTML = STEPS.map(([k, label]) => `<li class="${stepState[k] ?? ''}">${label}</li>`).join('') +
    (err ? `<li class="error">${err} <button id="retry">Retry</button></li>` : '');
  const r = document.getElementById('retry');
  if (r) r.onclick = () => suggest();
}
const tick = () => new Promise((r) => setTimeout(r, 20));
async function step<T>(k: StepKey, fn: () => T | Promise<T>): Promise<T> {
  stepState[k] = 'run'; renderSteps(); await tick();
  try {
    const v = await fn();
    stepState[k] = 'done'; renderSteps();
    return v;
  } catch (e) { stepState[k] = 'err'; throw e; }
}

function resetRound() {
  state.round = null; state.layers = null; state.projectedView = null; state.completionChoice = 0;
  state.layerChoice = { mode: 'full', layer: 0 };
  project(null, paper.projection, monitor);
  for (const [k] of STEPS) delete stepState[k];
  renderSteps(); renderInspector(); renderVersions(); renderViewStatus();
}

async function suggest() {
  if (state.busy) return;
  if (!state.colorEmbedding) { alert('Train the colour embedding first (process 1, bottom right).'); return; }
  state.busy = true;
  document.body.classList.add('busy');
  for (const [k] of STEPS) delete stepState[k];
  try {
    await step('request', () => 'suggest');                                           // request_1
    const capture = await step('capture', () => capturePaper(paper.composite()));      // capture_1
    const processedImage = await step('process', () => processImage(capture, PAPER));  // processed_image_1
    const extraction = await step('extract', () => extractPieces(processedImage));     // pieces_1*, used_colors_1*
    const usedColors = extraction.usedColors;
    const segments = await step('compose', () => composeSegments(extraction.pieces, extraction.center, usedColors)); // segments_1*
    const toFill = segments.filter((s) => !s.userColor).length;
    renderInspector({ capture, processedImage, extraction, usedColors, segments } as Partial<Round>);
    const suggestedColors = await step('match', async () =>                           // suggested_colors_1*
      (await api.match({ usedColors: usedColors.map((u) => ({ hex: u.hex, area: u.area })), segmentsToFill: toFill })).suggestedColors);
    const aiPalettes = await step('palettes', () => selectPalettes(suggestedColors, toFill)); // ai_palettes_1*
    const completedMandalas = await step('colorize', () => aiPalettes.map((p) => colorize(processedImage, extraction, segments, p))); // completed_mandalas_1*
    state.round = { capture, processedImage, extraction, usedColors, segments, suggestedColors, aiPalettes, completedMandalas };
    state.roundCount++;
    state.completionChoice = 0;
    state.layers = null;
    state.layerChoice = { mode: 'full', layer: state.layerChoice.layer };
    await step('project', () => updateProjection());                                   // projected_view_1
    $('#paper-status').textContent = 'Projected a completed version on the paper. Browse with ◀ ▶, or keep colouring.';
    renderInspector(state.round);
    renderVersions();
  } catch (e) {
    renderSteps((e as Error).message);
  } finally {
    state.busy = false;
    document.body.classList.remove('busy');
  }
}

// ---------- processes 3 & 4: views onto the completed versions ----------
// tool_2 select: completion_choice_1 -> selected_completion_1
function selectCompletion(i: number): CompletedMandala { return state.round!.completedMandalas[i]; }

// tool_2 decompose (cached per chosen version) -> layers_1*
function currentLayers(): Layer[] {
  if (!state.layers || state.layers.forCompletion !== state.completionChoice)
    state.layers = { forCompletion: state.completionChoice, layers: decomposeLayers(selectCompletion(state.completionChoice), state.round!.extraction) };
  return state.layers.layers;
}

// tool_3 execute -> projected_view
function updateProjection() {
  const r = state.round;
  if (!r) return;
  const selectedCompletion = selectCompletion(state.completionChoice);
  if (state.layerChoice.mode === 'layer') {
    const selectedLayer = selectLayer(currentLayers(), state.layerChoice.layer); // selected_layer_1
    state.projectedView = buildProjection(selectedCompletion.image, selectedCompletion.added, selectedLayer.mask,
      `Version ${state.completionChoice + 1} · layer ${selectedLayer.index + 1}/${LAYER_COUNT}`);
  } else {
    state.projectedView = buildProjection(selectedCompletion.image, selectedCompletion.added, null, `Version ${state.completionChoice + 1} · full`);
  }
  project(state.projectorOn ? state.projectedView : null, paper.projection, monitor);
  renderVersions(); renderViewStatus(); renderLayerStrip();
}

function keypad(key: string) {
  if (key === 'suggest') return void suggest();
  if (key === 'hide') { state.projectorOn = !state.projectorOn; project(state.projectorOn ? state.projectedView : null, paper.projection, monitor); renderViewStatus(); return; }
  const r = state.round;
  if (!r || state.busy) { flash('No completed versions yet — press Suggest first.'); return; }
  const n = r.completedMandalas.length;
  switch (key) {
    case 'prev': state.completionChoice = (state.completionChoice + n - 1) % n; break; // [human select] completion_choice_1
    case 'next': state.completionChoice = (state.completionChoice + 1) % n; break;
    case 'full': state.layerChoice = { ...state.layerChoice, mode: 'full' }; break;   // [human select] layer_choice_1
    case 'layer': state.layerChoice = { ...state.layerChoice, mode: 'layer' }; break;
    case 'up': state.layerChoice = { mode: 'layer', layer: Math.min(LAYER_COUNT - 1, state.layerChoice.layer + (state.layerChoice.mode === 'layer' ? 1 : 0)) }; break;
    case 'down': state.layerChoice = { mode: 'layer', layer: Math.max(0, state.layerChoice.layer - (state.layerChoice.mode === 'layer' ? 1 : 0)) }; break;
  }
  state.projectorOn = true;
  updateProjection();
}
function flash(msg: string) { const s = $('#view-status'); s.textContent = msg; s.classList.add('warn'); setTimeout(() => s.classList.remove('warn'), 1200); }

document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b) => (b.onclick = () => keypad(b.dataset.key!)));
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const map: Record<string, string> = { s: 'suggest', Enter: 'suggest', ArrowLeft: 'prev', ArrowRight: 'next', f: 'full', l: 'layer', ArrowUp: 'up', ArrowDown: 'down', h: 'hide' };
  const k = map[e.key];
  if (k) { e.preventDefault(); keypad(k); }
});

// ---------- rendering of representations ----------
function thumb(img: RGBAImage, size = 110) {
  const c = toCanvas(img);
  c.style.width = c.style.height = `${size}px`;
  return c;
}
function swatches(list: { hex: string; title?: string }[]) {
  return `<div class="swatches">${list.map((s) => `<span class="sw" style="background:${s.hex}" title="${s.title ?? s.hex}"></span>`).join('')}</div>`;
}
function labelMap(ex: Extraction, colorOf: (pieceId: number) => string | null): RGBAImage {
  const img = createImage(ex.width, ex.height, [255, 255, 255, 255]);
  const cache = new Map<number, number[]>();
  for (let p = 0; p < ex.labels.length; p++) {
    const l = ex.labels[p];
    if (ex.lineMask[p] && !l) { img.data.set([40, 40, 40, 255], p * 4); continue; }
    if (!l) continue;
    if (!cache.has(l)) { const h = colorOf(l - 1); cache.set(l, h ? [...hexToRgb(h), 255] : [255, 255, 255, 255]); }
    img.data.set(cache.get(l)!, p * 4);
  }
  return img;
}
const hueHex = (i: number) => rgbToHex(hsl(i * 137.508 % 360));
function hsl(h: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 30) % 12; return 0.62 - 0.27 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function renderInspector(r: Partial<Round> | null = state.round) {
  const host = $('#inspector');
  host.innerHTML = '';
  $('#round').textContent = state.roundCount ? `round ${state.roundCount}` : '';
  if (!r) { host.innerHTML = '<p class="muted">Press <b>Suggest</b> to photograph the paper and compute completions.</p>'; return; }
  const add = (title: string, el: HTMLElement | string) => {
    const fig = document.createElement('figure');
    fig.innerHTML = `<figcaption>${title}</figcaption>`;
    if (typeof el === 'string') fig.insertAdjacentHTML('beforeend', el); else fig.appendChild(el);
    host.appendChild(fig);
  };
  if (r.capture) add('capture', thumb(r.capture));
  if (r.processedImage) add('processed image', thumb(r.processedImage));
  if (r.extraction) add(`pieces (${r.extraction.pieces.length})`, thumb(labelMap(r.extraction, (id) => hueHex(id))));
  if (r.segments && r.extraction) {
    const segOf = new Map<number, number>();
    r.segments.forEach((s) => s.pieceIds.forEach((p) => segOf.set(p, s.id)));
    add(`segments (${r.segments.length})`, thumb(labelMap(r.extraction, (id) => hueHex(segOf.get(id) ?? 0))));
  }
  if (r.usedColors) add('used colours', r.usedColors.length ? swatches(r.usedColors.map((u) => ({ hex: u.hex, title: `${u.hex} · ${u.area}px` }))) : '<span class="muted">none yet</span>');
  if (r.suggestedColors)
    add('suggested colours (harmony)', `<div class="suggested">${r.suggestedColors.map((s) =>
      `<div class="sg" title="${s.reason}"><span class="sw" style="background:${s.hex}"></span><span class="bar"><i style="width:${Math.max(0, (s.harmony + 1) * 50)}%"></i></span><code>${s.hex}</code></div>`).join('')}</div>`);
  if (r.aiPalettes) add('AI palettes', r.aiPalettes.map((p) => `<div class="pal"><span>${p.name}</span>${swatches(p.colors.map((hex) => ({ hex })))}</div>`).join(''));
}

function renderVersions() {
  const host = $('#versions');
  host.innerHTML = '';
  const r = state.round;
  if (!r) return;
  r.completedMandalas.forEach((c, i) => {
    const t = thumb(c.image, 64);
    t.className = i === state.completionChoice ? 'on' : '';
    t.title = `Version ${i + 1}: ${c.palette.name}`;
    t.onclick = () => { state.completionChoice = i; updateProjection(); };
    host.appendChild(t);
  });
}

function renderLayerStrip() {
  const old = document.getElementById('layer-strip');
  old?.remove();
  if (!state.round || state.layerChoice.mode !== 'layer') return;
  const strip = document.createElement('div');
  strip.id = 'layer-strip';
  strip.className = 'versions';
  currentLayers().forEach((L) => {
    const t = thumb(L.image, 44);
    t.className = L.index === state.layerChoice.layer ? 'on' : '';
    t.title = `Layer ${L.index + 1}`;
    t.onclick = () => { state.layerChoice = { mode: 'layer', layer: L.index }; updateProjection(); };
    strip.appendChild(t);
  });
  $('#versions').after(strip);
}

function renderViewStatus() {
  const s = $('#view-status');
  s.classList.remove('warn');
  if (!state.round) { s.textContent = 'Projector idle'; return; }
  s.textContent = `${state.projectorOn ? '' : '(projector off) '}${state.projectedView?.label ?? ''} — ${selectCompletion(state.completionChoice).palette.name}`;
  document.querySelectorAll('[data-key="layer"]').forEach((b) => b.classList.toggle('on', state.layerChoice.mode === 'layer'));
  document.querySelectorAll('[data-key="full"]').forEach((b) => b.classList.toggle('on', state.layerChoice.mode === 'full'));
}

// ---------- process 1: colour embedding ----------
function renderEmbedding(training = false) {
  const host = $('#embedding');
  const e = state.colorEmbedding;
  host.innerHTML = e
    ? `<p class="muted">${e.vocab.length} colours × ${e.dims} dims, trained on ${e.trainingPaletteCount} palettes · ${new Date(e.trainedAt).toLocaleString()}<br>
       mean similarity of colours sharing a palette <b>${e.quality.coOccurringSimilarity.toFixed(2)}</b> vs random pairs <b>${e.quality.randomSimilarity.toFixed(2)}</b></p>
       <canvas id="emb-map" width="300" height="200"></canvas>`
    : '<p>No trained embedding yet.</p>';
  host.insertAdjacentHTML('beforeend', `<button id="train" ${training ? 'disabled' : ''}>${training ? 'Training… (this can take a minute)' : e ? 'Retrain from palettes' : 'Train colour embedding'}</button>`);
  $('#train').onclick = async () => {
    renderEmbedding(true);
    try { state.colorEmbedding = (await api.train()).embedding; } catch (err) { alert((err as Error).message); }
    renderEmbedding();
  };
  if (e) drawEmbeddingMap(e, $<HTMLCanvasElement>('#emb-map'));
}

/** Shows the numeric embedding as positions: first two principal components. */
function drawEmbeddingMap(e: ColorEmbedding, c: HTMLCanvasElement) {
  const X = e.vectors;
  const mean = X[0].map((_, j) => X.reduce((s, v) => s + v[j], 0) / X.length);
  const C = X.map((v) => v.map((x, j) => x - mean[j]));
  const pcs: number[][] = [];
  for (let k = 0; k < 2; k++) {
    let w = mean.map((_, j) => Math.sin(j + 1 + k));
    for (let it = 0; it < 60; it++) {
      const proj = C.map((v) => v.reduce((s, x, j) => s + x * w[j], 0));
      w = w.map((_, j) => C.reduce((s, v, i) => s + v[j] * proj[i], 0));
      for (const p of pcs) { const d = w.reduce((s, x, j) => s + x * p[j], 0); w = w.map((x, j) => x - d * p[j]); }
      const n = Math.hypot(...w) || 1; w = w.map((x) => x / n);
    }
    pcs.push(w);
  }
  const pts = C.map((v) => pcs.map((p) => v.reduce((s, x, j) => s + x * p[j], 0)));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fafafa'; ctx.fillRect(0, 0, c.width, c.height);
  pts.forEach(([x, y], i) => {
    ctx.beginPath();
    ctx.arc(12 + ((x - x0) / (x1 - x0 || 1)) * (c.width - 24), 12 + ((y - y0) / (y1 - y0 || 1)) * (c.height - 24), 7, 0, Math.PI * 2);
    ctx.fillStyle = e.vocab[i].hex; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.stroke();
  });
}

api.embedding().then(({ embedding, training }) => { state.colorEmbedding = embedding; renderEmbedding(training); })
  .catch(() => { $('#embedding').textContent = 'API not reachable — start the server with npm run dev.'; });
renderSteps(); renderInspector(); renderViewStatus();
