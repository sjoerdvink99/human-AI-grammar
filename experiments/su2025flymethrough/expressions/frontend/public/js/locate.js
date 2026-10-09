// Process 4: masks -[human select]-> confirmed_masks -[model_1 extract]-> propagated_masks
//   -[model_2 translate]-> depth_maps -[tool_3 translate]-> segmentation_clouds
//   -[tool_3 execute]-> intersection_points -[tool_3 extract]-> bounding_boxes
import { ctx, api, P, fileUrl, refresh, waitJob, renderJob, toast, onState, escapeHtml, typeColor, loadImage, drawOverlay, polyBounds } from './api.js';
import { Viewer, loadMesh } from './viewer3d.js';

const $ = (id) => document.getElementById(id);
let viewer, meshFor = null, resultFor = null, running = false;

export function init() {
  viewer = new Viewer($('locate-viewer'));
  $('confirm-all').onclick = () => setAll(true);
  $('confirm-none').onclick = () => setAll(false);
  $('run-locate').onclick = run;
  $('loc-show-clouds').onchange = (e) => viewer.show('clouds', e.target.checked);
  $('loc-show-inter').onchange = (e) => viewer.show('inter', e.target.checked);
  $('loc-show-boxes').onchange = (e) => viewer.show('boxes', e.target.checked);
  $('loc-show-depth').onchange = () => { resultFor = null; render(ctx.state); };
  onState(render);
}

function withMask(s) { return s.annotations.filter((a) => a.current_round && a.rounds[a.current_round - 1].polygon); }

async function setAll(on) {
  for (const a of withMask(ctx.state)) {
    const valid = a.rounds[a.current_round - 1].valid;
    if (on && !valid) continue;
    if (a.confirmed !== on) await api(P(`/annotations/${a.id}/confirmed`), { method: 'PUT', json: { confirmed: on } });
  }
  await refresh();
}

async function run() {
  if (running) return;
  running = true; $('run-locate').disabled = true;
  try {
    const { job } = await api(P('/locate'), { method: 'POST', json: { max_frames: +$('max-frames').value || 8 } });
    await track(job);
  } catch (e) { toast(e.message, true); }
  running = false; $('run-locate').disabled = false;
}

export async function track(job) {
  try {
    const j = await waitJob(job, (j) => renderJob($('locate-status'), $('locate-log'), j));
    toast(`${j.result.facilities} facilities located${j.result.errors.length ? ` (${j.result.errors.length} model errors)` : ''}`, j.result.errors.length > 0);
  } catch (e) { toast(e.message, true); }
  resultFor = null;
  await refresh();
}

export async function resumeJobs() {
  const jobs = await api(`/api/jobs?project=${ctx.pid}`);
  const j = jobs.find((x) => x.kind === 'locate' && x.status === 'running');
  if (j) { running = true; $('run-locate').disabled = true; await track(j.id); running = false; $('run-locate').disabled = false; }
}

async function render(s) {
  if (!s) { $('confirm-list').innerHTML = ''; $('locate-frames').innerHTML = ''; $('locate-stats').innerHTML = ''; return; }
  // [human select] confirm masks
  const items = withMask(s);
  $('confirm-list').innerHTML = items.map((a) => {
    const r = a.rounds[a.current_round - 1];
    return `<div class="confirm-item"><input type="checkbox" data-id="${a.id}" ${a.confirmed ? 'checked' : ''}>
      <canvas data-id="${a.id}"></canvas>
      <div class="txt"><b style="color:${typeColor(a.type)}">#${a.id}</b> ${escapeHtml(a.type)}<br><span class="muted">frame ${a.frame} · round ${r.round}</span>
      ${r.warnings?.length ? `<br><span style="color:var(--warn)">⚠ ${r.warnings.length} warning(s)</span>` : ''}</div></div>`;
  }).join('') || '<p class="muted small">No masks yet — segment objects in the Annotate tab.</p>';
  $('confirm-list').querySelectorAll('input').forEach((el) => el.onchange = async () => {
    try { await api(P(`/annotations/${el.dataset.id}/confirmed`), { method: 'PUT', json: { confirmed: el.checked } }); await refresh(); }
    catch (e) { toast(e.message, true); el.checked = !el.checked; }
  });
  for (const cv of $('confirm-list').querySelectorAll('canvas')) {
    const a = s.annotations.find((x) => x.id === +cv.dataset.id), f = s.video_frames[a.frame];
    const poly = a.rounds[a.current_round - 1].polygon;
    loadImage(fileUrl(f.file)).then((im) => drawOverlay(cv, im, { polys: [{ poly, color: typeColor(a.type) }], crop: polyBounds(poly, 30, f.width, f.height), scale: 1 }));
  }
  $('run-locate').disabled = running || !s.annotations.some((a) => a.confirmed) || s.reconstruction.status !== 'done';

  // 3D context
  if (s.reconstruction.status === 'done' && meshFor !== s.id) {
    meshFor = s.id;
    const mesh = await loadMesh(fileUrl(s.mesh.file));
    viewer.setMesh(s.mesh, mesh.heights, fileUrl(s.mesh.texture));
    viewer.frameAll();
  }
  const L = s.locate;
  const key = L ? `${s.id}:${L.created}` : null;
  if (key === resultFor) return;
  resultFor = key;
  viewer.clear('clouds'); viewer.clear('inter'); viewer.clear('boxes');
  if (!L) { $('locate-frames').innerHTML = ''; $('locate-stats').innerHTML = ''; return; }
  const typeOfObj = Object.fromEntries(s.annotations.map((a) => [a.id, a.type]));
  // segmentation clouds & intersection points
  const [clouds, inter] = await Promise.all([fetch(fileUrl(L.clouds_file)).then((r) => r.json()), fetch(fileUrl(L.intersections_file)).then((r) => r.json())]);
  for (const c of clouds) viewer.addPoints('clouds', c.xyz, '#9aa4b1', 0.6);
  for (const c of inter) viewer.addPoints('inter', c.xyz, typeColor(typeOfObj[c.object_id]), 0.9);
  viewer.setBoxes(L.bounding_boxes, typeColor);
  viewer.show('clouds', $('loc-show-clouds').checked); viewer.show('inter', $('loc-show-inter').checked); viewer.show('boxes', $('loc-show-boxes').checked);

  // propagated masks (and depth maps) per frame
  const showDepth = $('loc-show-depth').checked;
  $('locate-frames').innerHTML = L.frames.map((f) => {
    const al = f.alignment;
    return `<figure><canvas data-f="${f.index}"></canvas>${showDepth ? `<img src="${fileUrl(f.depth_png)}" title="depth map (model_2)">` : ''}
      <figcaption>frame ${f.index}${f.reference ? ' · reference (confirmed masks)' : ' · propagated'} · ${Object.keys(f.masks).length} masks
      · depth fit ${al.median_rel_error != null ? `±${Math.round(al.median_rel_error * 100)}%` : 'n/a'}</figcaption></figure>`;
  }).join('');
  for (const cv of $('locate-frames').querySelectorAll('canvas')) {
    const f = L.frames.find((x) => x.index === +cv.dataset.f), vf = s.video_frames[f.index];
    const polys = Object.entries(f.masks).map(([oid, poly]) => ({ poly, color: typeColor(typeOfObj[oid]), label: `#${oid}`, dashed: !f.reference }));
    loadImage(fileUrl(vf.file)).then((im) => drawOverlay(cv, im, { polys }));
  }
  // per-object statistics
  const byObj = {};
  for (const st of L.stats) {
    const o = byObj[st.object_id] ||= { frames: 0, cloud: 0, hit: 0, agree: 0 };
    o.frames++; o.cloud += st.n_cloud; o.hit += st.n_hit; o.agree += st.n_agree;
  }
  const facOf = {};
  for (const b of L.bounding_boxes) for (const o of b.object_ids) facOf[o] = b.id;
  $('locate-stats').innerHTML = `<table class="table"><tr><th>object</th><th>type</th><th>frames with mask</th><th>cloud pts</th><th>mesh hits</th><th>depth agreement</th><th>facility</th></tr>
    ${Object.entries(byObj).map(([oid, o]) => `<tr><td>#${oid}</td><td>${escapeHtml(typeOfObj[oid] || '?')}</td><td>${o.frames}</td><td>${o.cloud}</td><td>${o.hit}</td>
      <td>${o.hit ? Math.round((100 * o.agree) / o.hit) : 0}%</td><td>${facOf[oid] || '—'}</td></tr>`).join('')}</table>
    ${L.errors.length ? `<div class="warn small">${L.errors.map(escapeHtml).join('<br>')}</div>` : ''}`;
}
