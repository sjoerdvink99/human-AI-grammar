// Processes 2 and 3.
//  2: video_frames_1* -[human select]-> selected_frames_1* -[human specify]-> object_types_1*
//     -[human select]-> annotation_points_1* -[model_1 extract]-> masks_1*
//  3: masks_1 -[human modify]-> annotation_points_2* -[model_1 extract]-> masks (loop, rounds kept)
import { ctx, api, P, fileUrl, refresh, setState, waitJob, toast, onState, escapeHtml, typeColor, loadImage, drawOverlay } from './api.js';

const $ = (id) => document.getElementById(id);
let activeFrame = null, activeObj = null, img = null, imgFor = null;
const segmenting = new Set();

export function init() {
  $('type-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = e.target.t.value.trim();
    if (!t) return;
    await saveTypes([...ctx.state.object_types, t]);
    e.target.t.value = '';
  });
  $('new-obj').addEventListener('click', newObject);
  const cv = $('annot-canvas');
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('mousedown', onCanvasClick);
  onState(render);
}

async function saveTypes(types) {
  try { await api(P('/object_types'), { method: 'PUT', json: { types } }); await refresh(); }
  catch (e) { toast(e.message, true); }
}

async function toggleFrame(i) {
  const sel = new Set(ctx.state.selected_frames);
  if (sel.has(i)) {
    if (ctx.state.annotations.some((a) => a.frame === i)) { toast('This frame has annotated objects; delete them first', true); return; }
    sel.delete(i);
  } else sel.add(i);
  await api(P('/selected_frames'), { method: 'PUT', json: { frames: [...sel] } });
  if (!sel.has(activeFrame)) activeFrame = null;
  if (activeFrame === null && sel.has(i)) activeFrame = i;
  await refresh();
}

async function newObject() {
  const type = $('new-obj-type').value;
  if (activeFrame === null) return toast('Pick a selected frame first', true);
  if (!type) return toast('Add an object type first', true);
  try {
    const a = await api(P('/annotations'), { method: 'POST', json: { frame: activeFrame, type } });
    activeObj = a.id;
    await refresh();
  } catch (e) { toast(e.message, true); }
}

function objsInFrame() { return ctx.state.annotations.filter((a) => a.frame === activeFrame); }
function currentPolygon(a) { return a.current_round ? a.rounds[a.current_round - 1].polygon : null; }

async function onCanvasClick(e) {
  e.preventDefault();
  if (activeFrame === null) return;
  const a = ctx.state.annotations.find((x) => x.id === activeObj && x.frame === activeFrame);
  if (!a) return toast('Create or pick an object first ("New object")', true);
  if (segmenting.has(a.id)) return;
  const cv = $('annot-canvas'), r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * (cv.width / r.width), y = (e.clientY - r.top) * (cv.height / r.height);
  let pts = a.points.slice();
  const hit = pts.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 9);
  if (hit >= 0) pts.splice(hit, 1);
  else pts.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, positive: !(e.shiftKey || e.button === 2) });
  // optimistic update, then persist ([human select] / [human modify])
  a.points = pts; draw();
  try {
    const upd = await api(P(`/annotations/${a.id}/points`), { method: 'PUT', json: { points: pts } });
    Object.assign(a, upd); setState(ctx.state);
  } catch (err) { toast(err.message, true); refresh(); }
}

async function segment(a) {
  segmenting.add(a.id); render(ctx.state);
  try {
    const { job } = await api(P(`/annotations/${a.id}/segment`), { method: 'POST' });
    const j = await waitJob(job);
    const w = j.result?.warnings || [];
    toast(w.length ? `Mask returned with warnings: ${w.join('; ')}` : 'Mask ready', w.length > 0);
  } catch (e) { toast(`Segmentation failed: ${e.message}`, true); }
  segmenting.delete(a.id);
  await refresh();
}

async function revert(a, round) {
  try { await api(P(`/annotations/${a.id}/revert`), { method: 'POST', json: { round } }); await refresh(); }
  catch (e) { toast(e.message, true); }
}

async function setType(a, type) {
  try { await api(P(`/annotations/${a.id}/type`), { method: 'PUT', json: { type } }); await refresh(); }
  catch (e) { toast(e.message, true); }
}

async function del(a) {
  if (!confirm(`Delete object #${a.id}?`)) return;
  await api(P(`/annotations/${a.id}`), { method: 'DELETE' });
  if (activeObj === a.id) activeObj = null;
  await refresh();
}

function render(s) {
  if (!s) { $('frame-picker').innerHTML = ''; $('selected-strip').innerHTML = ''; $('objects').innerHTML = ''; $('types').innerHTML = ''; return; }
  // object types
  $('types').innerHTML = s.object_types.map((t) =>
    `<span class="chip"><span class="sw" style="background:${typeColor(t)}"></span>${escapeHtml(t)}<button data-t="${escapeHtml(t)}" title="remove">×</button></span>`).join('')
    || '<span class="muted small">No types yet.</span>';
  $('types').querySelectorAll('button').forEach((b) => b.onclick = () => saveTypes(s.object_types.filter((t) => t !== b.dataset.t)));
  const sel = $('new-obj-type'), prev = sel.value;
  sel.innerHTML = s.object_types.map((t) => `<option>${escapeHtml(t)}</option>`).join('');
  if (s.object_types.includes(prev)) sel.value = prev;

  // frame picker (all video frames) and selected strip
  const reg = new Map((s.camera_poses || []).map((p) => [p.index, p.registered]));
  const selected = new Set(s.selected_frames);
  $('frame-picker').innerHTML = s.video_frames.map((f) =>
    `<div class="thumb ${selected.has(f.index) ? 'selected' : ''} ${reg.get(f.index) === false ? 'unreg' : ''}" data-i="${f.index}" title="click to ${selected.has(f.index) ? 'deselect' : 'select'} frame ${f.index}">
      <img src="${fileUrl(f.file)}" loading="lazy"><span class="idx">${f.index}</span><input type="checkbox" ${selected.has(f.index) ? 'checked' : ''} tabindex="-1"></div>`).join('');
  $('frame-picker').querySelectorAll('.thumb').forEach((el) => el.onclick = () => toggleFrame(+el.dataset.i));
  $('sel-count').textContent = `${selected.size} selected`;
  if (activeFrame !== null && !selected.has(activeFrame)) activeFrame = null;
  if (activeFrame === null && selected.size) activeFrame = s.selected_frames[0];
  $('selected-strip').innerHTML = s.selected_frames.map((i) => {
    const f = s.video_frames[i], n = s.annotations.filter((a) => a.frame === i).length;
    return `<div class="thumb ${i === activeFrame ? 'active' : ''}" data-i="${i}" title="annotate frame ${i}"><img src="${fileUrl(f.file)}"><span class="idx">${i} · ${n} obj</span></div>`;
  }).join('');
  $('selected-strip').querySelectorAll('.thumb').forEach((el) => el.onclick = () => { activeFrame = +el.dataset.i; activeObj = null; render(ctx.state); });

  // objects in the active frame
  const objs = activeFrame === null ? [] : objsInFrame();
  if (!objs.some((a) => a.id === activeObj)) activeObj = objs.length ? objs[objs.length - 1].id : null;
  $('objects').innerHTML = objs.map((a) => {
    const pos = a.points.filter((p) => p.positive).length, neg = a.points.length - pos;
    const cur = a.current_round ? a.rounds[a.current_round - 1] : null;
    let status;
    if (segmenting.has(a.id)) status = '⏳ model_1 is segmenting…';
    else if (cur) status = `mask from round ${cur.round}${cur.confidence != null ? ` · confidence ${(+cur.confidence).toFixed(2)}` : ''}`;
    else if (a.rounds.length) status = 'points changed — re-segment to get a new mask';
    else status = 'no mask yet';
    const warns = cur?.warnings?.length ? `<div class="warn">⚠ ${cur.warnings.map(escapeHtml).join('<br>⚠ ')}</div>` : '';
    return `<div class="obj ${a.id === activeObj ? 'active' : ''}" data-id="${a.id}">
      <div class="head"><b style="color:${typeColor(a.type)}">#${a.id}</b>
        <select data-role="type">${s.object_types.map((t) => `<option ${t === a.type ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select>
        <button class="danger" data-role="del" title="delete">✕</button></div>
      <div class="meta">${pos} include · ${neg} exclude · ${status}</div>${warns}
      <div class="row small"><button data-role="seg" ${pos === 0 || segmenting.has(a.id) ? 'disabled' : ''}>${a.rounds.length ? 'Re-segment' : 'Segment'}</button>
        ${a.confirmed ? '<span class="chip">confirmed</span>' : ''}</div>
      ${a.rounds.length ? `<div class="rounds">rounds: ${a.rounds.map((r) => `<button data-round="${r.round}" class="${r.round === a.current_round ? 'cur' : ''}" title="${r.points.length} points${r.polygon ? '' : ' · no mask'}">${r.round}</button>`).join('')}</div>` : ''}
    </div>`;
  }).join('') || (activeFrame === null ? '' : '<p class="muted small">No objects yet — press "New object".</p>');
  $('objects').querySelectorAll('.obj').forEach((el) => {
    const a = s.annotations.find((x) => x.id === +el.dataset.id);
    el.onclick = (e) => { if (e.target.closest('button,select')) return; activeObj = a.id; render(ctx.state); };
    el.querySelector('[data-role=type]').onchange = (e) => setType(a, e.target.value);
    el.querySelector('[data-role=del]').onclick = () => del(a);
    el.querySelector('[data-role=seg]').onclick = () => segment(a);
    el.querySelectorAll('[data-round]').forEach((b) => b.onclick = () => revert(a, +b.dataset.round));
  });
  draw();
}

async function draw() {
  const cv = $('annot-canvas');
  if (activeFrame === null || !ctx.state) { cv.classList.add('hidden'); $('annot-empty').classList.remove('hidden'); return; }
  cv.classList.remove('hidden'); $('annot-empty').classList.add('hidden');
  const f = ctx.state.video_frames[activeFrame];
  const url = fileUrl(f.file);
  if (imgFor !== url) { img = await loadImage(url); imgFor = url; }
  const objs = objsInFrame();
  const polys = objs.map((a) => ({ poly: currentPolygon(a), color: typeColor(a.type), label: `#${a.id}`, width: a.id === activeObj ? 3 : 1.5, fillAlpha: a.id === activeObj ? 0.35 : 0.18 }));
  const act = objs.find((a) => a.id === activeObj);
  drawOverlay(cv, img, { polys, points: act ? act.points : [] });
}
