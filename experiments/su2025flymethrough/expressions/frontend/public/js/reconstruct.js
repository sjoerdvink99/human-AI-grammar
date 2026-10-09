// Process 1 view: drone_video_1 -> [tool_1 extract] -> video_frames_1* -> [tool_2 execute] -> camera_poses_1 + mesh_1
import { ctx, api, fileUrl, refresh, waitJob, renderJob, toast, onState } from './api.js';
import { Viewer, loadMesh } from './viewer3d.js';

let viewer, shownFor = null;
const $ = (id) => document.getElementById(id);

export function init({ selectProject }) {
  viewer = new Viewer($('recon-viewer'));
  const form = $('new-project');
  const start = async (demo) => {
    const fd = new FormData(form);
    if (demo) { fd.delete('video'); fd.append('demo', 'true'); }
    else if (!form.video.files.length) { toast('Choose a video file first', true); return; }
    try {
      const r = await api('/api/projects', { method: 'POST', body: fd });
      await selectProject(r.project);
      track(r.job);
    } catch (e) { toast(e.message, true); }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); start(false); });
  $('use-demo').addEventListener('click', () => start(true));
  $('recon-show-points').addEventListener('change', (e) => viewer.show('points', e.target.checked));
  $('recon-show-cams').addEventListener('change', (e) => viewer.show('cams', e.target.checked));
  $('recon-show-mesh').addEventListener('change', (e) => viewer.show('mesh', e.target.checked));
  onState(render);
}

export async function track(jobId) {
  try {
    await waitJob(jobId, (j) => renderJob($('recon-status'), $('recon-log'), j));
    toast('Reconstruction finished');
  } catch (e) { toast(e.message, true); }
  await refresh();
}

export async function resumeJobs() {
  const jobs = await api(`/api/jobs?project=${ctx.pid}`);
  const j = jobs.find((x) => x.kind === 'reconstruct' && x.status === 'running');
  if (j) track(j.id);
}

async function render(s) {
  const strip = $('recon-frames');
  if (!s) { strip.innerHTML = ''; $('recon-summary').textContent = ''; return; }
  const reg = new Map((s.camera_poses || []).map((p) => [p.index, p.registered]));
  strip.innerHTML = s.video_frames.map((f) =>
    `<div class="thumb ${reg.get(f.index) === false ? 'unreg' : ''}" title="frame ${f.index} · t=${f.time}s${reg.get(f.index) === false ? ' · not registered' : ''}">
      <img src="${fileUrl(f.file)}" loading="lazy"><span class="idx">${f.index}</span></div>`).join('');
  const rs = s.reconstruction;
  $('recon-summary').textContent = rs.status === 'done'
    ? `${rs.registered}/${s.video_frames.length} frames registered · ${rs.n_points} sparse points · mesh ${s.mesh.nx}×${s.mesh.ny} cells @ ${s.mesh.cell.toFixed(2)} m`
    : rs.status === 'error' ? `Reconstruction failed: ${rs.error}` : `Reconstruction ${rs.status}`;
  if (rs.status === 'error') $('recon-status').innerHTML = `<span style="color:var(--neg)">${rs.error}</span>`;
  if (rs.status === 'done' && shownFor !== s.id) {
    shownFor = s.id;
    const mesh = await loadMesh(fileUrl(s.mesh.file));
    viewer.setMesh(s.mesh, mesh.heights, fileUrl(s.mesh.texture));
    viewer.setCameras(s.camera_poses, Math.max(2, s.mesh.cell * 6));
    const pts = await (await fetch(fileUrl('recon/points.json'))).json();
    viewer.setPoints('points', pts.xyz, null, 0.8, pts.rgb);
    viewer.show('points', $('recon-show-points').checked);
    viewer.frameAll();
  }
  if (rs.status !== 'done' && shownFor === s.id) shownFor = null;
  if (!s || rs.status !== 'done') { viewer.clear('mesh'); viewer.clear('cams'); viewer.clear('points'); }
}
