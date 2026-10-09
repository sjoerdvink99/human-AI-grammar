// Process 5: mesh + bounding_boxes + object_types -[tool_4 compose]-> map_view + facility_list
//   -[human select]-> selected_facility -[tool_4 modify]-> focused_map_view
import { ctx, api, P, fileUrl, toast, onState, escapeHtml, loadImage, drawOverlay, polyBounds } from './api.js';
import { Viewer, loadMesh } from './viewer3d.js';

const $ = (id) => document.getElementById(id);
let viewer, composed = null, composedFor = null, selected = null;

export function init() {
  viewer = new Viewer($('map-viewer'));
  viewer.onPick = (b) => select(b.id);
  $('map-reset').onclick = () => select(null);
  onState(() => { if ($('tab-map').classList.contains('active')) show(); });
}

/** Called when the Map tab opens: [tool_4 compose]. */
export async function show() {
  const s = ctx.state;
  if (!s?.locate) {
    composed = null; composedFor = null;
    $('facility-table').innerHTML = '<tr><td class="muted">No facilities yet — run “Propagate &amp; locate” first.</td></tr>';
    $('type-counts').innerHTML = ''; viewer.clear('boxes'); $('focus-card').classList.add('hidden');
    return;
  }
  const key = `${s.id}:${s.locate.created}`;
  if (composedFor === key) return;
  composedFor = key;
  try { composed = await api(P('/map')); } catch (e) { toast(e.message, true); return; }
  const mesh = await loadMesh(fileUrl(s.mesh.file));
  viewer.setMesh(s.mesh, mesh.heights, fileUrl(s.mesh.texture));
  const colors = composed.map_view.colors;
  viewer.setBoxes(composed.map_view.boxes, (t) => colors[t] || '#999');
  $('type-counts').innerHTML = Object.entries(composed.map_view.counts).map(([t, n]) =>
    `<span class="chip"><span class="sw" style="background:${colors[t]}"></span>${escapeHtml(t)}: ${n}</span>`).join('');
  selected = null;
  renderTable();
  viewer.frameAll();
  $('focus-card').classList.add('hidden');
}

function renderTable() {
  const rows = composed.facility_list;
  $('facility-table').innerHTML = `<thead><tr><th>id</th><th>type</th><th>x, y (m)</th><th>L×W×H (m)</th><th>area m²</th><th>frames</th></tr></thead>
    <tbody>${rows.map((f) => `<tr data-id="${f.id}" class="${f.id === selected ? 'sel' : ''}">
      <td><b style="color:${f.color}">${f.id}</b></td><td>${escapeHtml(f.type)}</td><td>${f.x.toFixed(1)}, ${f.y.toFixed(1)}</td>
      <td>${f.length_m}×${f.width_m}×${f.height_m}</td><td>${f.footprint_m2}</td><td>${f.frames}</td></tr>`).join('')}</tbody>`;
  $('facility-table').querySelectorAll('tbody tr').forEach((tr) => tr.onclick = () => select(tr.dataset.id === selected ? null : tr.dataset.id));
}

/** [human select] selected_facility -> [tool_4 modify] focused_map_view. */
function select(id) {
  selected = id;
  renderTable();
  viewer.highlight(id);
  viewer.setMeshDim(!!id);
  const card = $('focus-card');
  if (!id) { viewer.frameAll(true); card.classList.add('hidden'); return; }
  const box = composed.map_view.boxes.find((b) => b.id === id);
  const rec = composed.facility_list.find((f) => f.id === id);
  viewer.focusBox(box);
  card.classList.remove('hidden');
  card.innerHTML = `<b style="color:${rec.color}">${rec.id}</b> · ${escapeHtml(rec.type)}<br>
    <span class="muted">centre (${rec.x.toFixed(1)}, ${rec.y.toFixed(1)}, ${rec.z.toFixed(1)}) m · ${rec.length_m}×${rec.width_m} m footprint, ${rec.height_m} m high ·
    ${rec.footprint_m2} m² · ${rec.volume_m3} m³ · seen in ${rec.frames} frames (${rec.points} surface points)</span>
    <div class="crops"></div>`;
  // views of the facility in the frames where it was segmented
  const s = ctx.state, crops = card.querySelector('.crops');
  for (const f of s.locate.frames.filter((fr) => box.object_ids.some((o) => fr.masks[o])).slice(0, 6)) {
    const vf = s.video_frames[f.index];
    const polys = box.object_ids.filter((o) => f.masks[o]).map((o) => ({ poly: f.masks[o], color: rec.color }));
    const cv = document.createElement('canvas'); crops.appendChild(cv);
    loadImage(fileUrl(vf.file)).then((im) => drawOverlay(cv, im, { polys, crop: polyBounds(polys[0].poly, 40, vf.width, vf.height) }));
  }
}
