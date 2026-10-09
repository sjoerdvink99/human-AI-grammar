// Process 3 — Local Re-drawing Iteration (loop)
// (render_1) -[human select]-> (+ region_1) -[human specify]-> (+ edit_prompt_1) -[model modify]~-> (render_1)
import { state, on, currentRender, pushRenderVersion, selectRenderVersion, saveDesign } from './state.js';
import { $, el, api, imgFor, setStatus, elapsed, renderLibrary, downloadPng, downloadSvg } from './util.js';

let region = { strokes: [] }; // region: brush strokes in image pixel coordinates
let canvas = null;
let busy = false;

export function initRedraw() {
  renderLibrary($('#rd-library'), state.config.library, $('#rd-prompt'), ['Motifs', 'Materials & gems', 'Craft techniques']);
  $('#rd-clear').addEventListener('click', () => ((region = { strokes: [] }), paint()));
  $('#rd-undo-stroke').addEventListener('click', () => (region.strokes.pop(), paint()));
  $('#rd-prompt').addEventListener('input', updateButton);
  $('#rd-generate').addEventListener('click', redraw);
  $('#rd-download').addEventListener('click', () => currentRender() && downloadPng(currentRender(), 'filigree-redraw'));
  $('#rd-download-svg').addEventListener('click', () => currentRender() && downloadSvg(currentRender(), 'filigree-redraw'));
  on('render', () => {
    region = { strokes: [] };
    renderStage();
  });
}

function renderStage() {
  const r = currentRender();
  const wrap = $('#rd-canvas-wrap');
  wrap.innerHTML = '';
  $('#rd-download').disabled = $('#rd-download-svg').disabled = !r;
  if (!r) return;
  const { versions, current } = state.render;
  $('#rd-title').textContent = `Render · version ${current + 1} of ${versions.length}`;
  wrap.style.width = `min(100%, ${r.width}px)`;
  wrap.append(imgFor(r, 'Render'));
  canvas = el('canvas', { width: r.width, height: r.height });
  wrap.append(canvas);
  attachBrush(canvas, r);
  paint();
  renderVersions();
}

function attachBrush(c, r) {
  let stroke = null;
  const pt = (e) => {
    const b = c.getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * r.width, ((e.clientY - b.top) / b.height) * r.height];
  };
  const brushRadius = () => {
    const b = c.getBoundingClientRect();
    return (Number($('#rd-brush').value) / 2) * (r.width / b.width);
  };
  c.addEventListener('pointerdown', (e) => {
    if (busy) return;
    c.setPointerCapture(e.pointerId);
    stroke = { radius: brushRadius(), points: [pt(e)] };
    region.strokes.push(stroke);
    paint();
  });
  c.addEventListener('pointermove', (e) => {
    if (!stroke) return;
    const p = pt(e);
    const last = stroke.points[stroke.points.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 2) {
      stroke.points.push(p);
      paint();
    }
  });
  const end = () => (stroke = null);
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
}

function paint() {
  updateButton();
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = ctx.fillStyle = '#e2675b';
  ctx.lineCap = ctx.lineJoin = 'round';
  // draw on an offscreen layer so overlapping strokes don't stack opacity
  const off = document.createElement('canvas');
  off.width = canvas.width;
  off.height = canvas.height;
  const o = off.getContext('2d');
  o.strokeStyle = o.fillStyle = '#e2675b';
  o.lineCap = o.lineJoin = 'round';
  for (const s of region.strokes) {
    o.lineWidth = s.radius * 2;
    o.beginPath();
    o.moveTo(...s.points[0]);
    if (s.points.length === 1) {
      o.arc(s.points[0][0], s.points[0][1], s.radius, 0, Math.PI * 2);
      o.fill();
      continue;
    }
    for (const p of s.points.slice(1)) o.lineTo(...p);
    o.stroke();
  }
  ctx.drawImage(off, 0, 0);
  ctx.restore();
}

function updateButton() {
  $('#rd-generate').disabled = busy || !currentRender() || !region.strokes.length || !$('#rd-prompt').value.trim();
}

async function redraw() {
  const status = $('#rd-status');
  const r = currentRender();
  const edit_prompt = $('#rd-prompt').value.trim();
  busy = true;
  updateButton();
  $('#rd-canvas-wrap').classList.add('busy');
  const stop = elapsed(status, 'Redrawing the brushed region…');
  try {
    const { render } = await api('/api/redraw', {
      render: { svg: r.svg, width: r.width, height: r.height },
      region,
      edit_prompt,
      version: state.render.versions.length + 1,
    });
    pushRenderVersion({ ...render, edit_prompt });
    setStatus(status, 'Region redrawn. Brush another region to keep refining, or step back to an earlier version.');
  } catch (e) {
    setStatus(status, e.message, 'error');
  } finally {
    stop();
    busy = false;
    $('#rd-canvas-wrap').classList.remove('busy');
    updateButton();
  }
}

function renderVersions() {
  const box = $('#rd-versions');
  box.innerHTML = '';
  state.render.versions.forEach((v, i) => {
    box.append(
      el('div', { class: 'card' + (i === state.render.current ? ' selected' : ''), onclick: () => selectRenderVersion(i) }, [
        el('span', { class: 'badge', text: `v${i + 1}` }),
        imgFor(v),
        el('div', { class: 'meta', text: i === 0 ? 'from I2I' : v.edit_prompt }),
      ])
    );
  });
  box.append(
    el('div', { class: 'card', onclick: () => saveDesign(currentRender(), 'Redraw') }, [
      el('div', { class: 'meta', text: '＋ Save current version to “Saved designs”' }),
    ])
  );
}
