// Process 2 — human modify: edit phrase segments (r5_1 → r5_2) in the practice view (r8_1 → r8_2).
import { state, changed, onChange } from './state.js';
import { setupCanvas, fmt } from './roll.js';
import { player, focusTime } from './app.js';
import { selectNotes } from '/shared/analysis.js';

const $ = (id) => document.getElementById(id);
const tl = $('timeline');
let geom = null;
let drag = null;
const MIN = 0.2;

export function drawTimeline() {
  if (!state.project) return;
  const { ctx, w, h } = setupCanvas(tl);
  const dur = state.project.duration || 1;
  const X = (t) => (t / dur) * w;
  geom = { X, inv: (px) => (px / w) * dur };
  ctx.clearRect(0, 0, w, h);
  // note density as a faint melody line
  ctx.fillStyle = '#3d4a63';
  const { lo, hi } = state.view;
  for (const n of state.notes) ctx.fillRect(X(n.start), h - 6 - ((n.midi - lo) / (hi - lo)) * (h - 18), Math.max(1, X(n.end) - X(n.start)), 2);
  state.segments.forEach((s, i) => {
    const sel = s.id === state.selectedSegId;
    ctx.fillStyle = sel ? 'rgba(90,169,255,0.45)' : i % 2 ? 'rgba(90,169,255,0.2)' : 'rgba(90,169,255,0.28)';
    ctx.fillRect(X(s.start), 4, X(s.end) - X(s.start), h - 8);
    ctx.fillStyle = sel ? '#cfe5ff' : '#5aa9ff';
    ctx.fillRect(X(s.start), 4, 2, h - 8); ctx.fillRect(X(s.end) - 2, 4, 2, h - 8);
  });
  // visible window of the piano roll
  ctx.strokeStyle = '#8d94a5'; ctx.strokeRect(X(state.view.t0), 1, X(state.view.span), h - 2);
  ctx.fillStyle = '#ff5d5d'; ctx.fillRect(X(player.time) - 1, 0, 2, h);
}

function hit(px) {
  for (const s of state.segments) {
    if (Math.abs(geom.X(s.start) - px) < 6) return { seg: s, edge: 'start' };
    if (Math.abs(geom.X(s.end) - px) < 6) return { seg: s, edge: 'end' };
  }
  const t = geom.inv(px);
  const seg = state.segments.find((s) => t >= s.start && t <= s.end);
  return seg ? { seg, edge: null } : null;
}

function select(id) {
  state.selectedSegId = id;
  renderList();
  changed('selection');
}

function edited() {
  state.segments.sort((a, b) => a.start - b.start);
  renderList();
  $('segSave').disabled = false; $('segRevert').disabled = false;
  $('segStatus').textContent = 'unsaved changes';
  changed('segments');
}

function nextId() {
  let k = 1;
  const ids = new Set(state.segments.map((s) => s.id));
  while (ids.has(`s${k}`)) k++;
  return `s${k}`;
}

export function initSegments() {
  tl.addEventListener('mousemove', (e) => {
    if (drag || !geom) return;
    const h = hit(e.offsetX);
    tl.style.cursor = h?.edge ? 'ew-resize' : 'pointer';
  });
  tl.addEventListener('mousedown', (e) => {
    if (!geom) return;
    const h = hit(e.offsetX);
    if (!h) { player.seek(geom.inv(e.offsetX)); focusTime(player.time, player.time); return; }
    select(h.seg.id);
    if (!h.edge) { player.seek(h.seg.start); focusTime(h.seg.start, h.seg.end); return; }
    drag = h;
    const r = tl.getBoundingClientRect();
    const idx = state.segments.indexOf(h.seg);
    const prev = state.segments[idx - 1], next = state.segments[idx + 1];
    const move = (ev) => {
      const t = geom.inv(ev.clientX - r.left);
      if (drag.edge === 'start') drag.seg.start = +Math.max(prev ? prev.end : 0, Math.min(drag.seg.end - MIN, t)).toFixed(2);
      else drag.seg.end = +Math.min(next ? next.start : state.project.duration, Math.max(drag.seg.start + MIN, t)).toFixed(2);
      renderList();
    };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); drag = null; edited(); };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  });

  $('segAdd').addEventListener('click', () => {
    const t = player.time;
    if (state.segments.some((s) => t >= s.start && t <= s.end)) return alert('The playhead is inside a phrase. Move it to a gap.');
    const next = state.segments.find((s) => s.start > t);
    const s = { id: nextId(), start: +t.toFixed(2), end: +Math.min(t + 2, next ? next.start : state.project.duration).toFixed(2) };
    state.segments.push(s); select(s.id); edited();
  });
  $('segSplit').addEventListener('click', () => {
    const t = player.time;
    const s = state.segments.find((x) => t > x.start + MIN && t < x.end - MIN);
    if (!s) return alert('Place the playhead inside a phrase to split it.');
    const b = { id: nextId(), start: +t.toFixed(2), end: s.end };
    s.end = +t.toFixed(2);
    state.segments.push(b); edited();
  });
  $('segMerge').addEventListener('click', () => {
    const i = state.segments.findIndex((s) => s.id === state.selectedSegId);
    if (i < 0 || i === state.segments.length - 1) return alert('Select a phrase that has a next phrase.');
    state.segments[i].end = state.segments[i + 1].end;
    state.segments.splice(i + 1, 1); edited();
  });
  $('segDelete').addEventListener('click', () => {
    const i = state.segments.findIndex((s) => s.id === state.selectedSegId);
    if (i < 0) return alert('Select a phrase first.');
    state.segments.splice(i, 1); state.selectedSegId = null; edited();
  });
  $('segSave').addEventListener('click', async () => {
    const r = await fetch(`/api/projects/${state.project.id}/segments`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ segments: state.segments }),
    }).then((x) => x.json());
    state.segments = r.segments; state.segmentsSaved = structuredClone(r.segments);
    state.project.segments = r.segments;
    $('segSave').disabled = true; $('segRevert').disabled = true;
    $('segStatus').textContent = `saved (version ${r.version})`;
    renderList(); changed('segments');
  });
  $('segRevert').addEventListener('click', () => {
    state.segments = structuredClone(state.segmentsSaved);
    $('segSave').disabled = true; $('segRevert').disabled = true; $('segStatus').textContent = 'reverted';
    renderList(); changed('segments');
  });
  onChange((w) => { if (w === 'project') { $('segSave').disabled = true; $('segRevert').disabled = true; $('segStatus').textContent = ''; renderList(); } });
}

function renderList() {
  $('segList').innerHTML = state.segments.map((s) => {
    const n = selectNotes(state.notes, s).length;
    return `<li data-id="${s.id}" class="${s.id === state.selectedSegId ? 'sel' : ''}"><span>${s.id}</span><span class="mono">${fmt(s.start)} – ${fmt(s.end)}</span><span class="hint">${n} notes</span></li>`;
  }).join('');
  $('segList').querySelectorAll('li').forEach((li) => li.addEventListener('click', () => {
    const s = state.segments.find((x) => x.id === li.dataset.id);
    select(s.id); player.seek(s.start); focusTime(s.start, s.end);
  }));
}
