// Entry point: project loading, process 1 progress, tool_2 compose (r8), main piano roll.
import { state, changed, onChange } from './state.js';
import { Player } from './media.js';
import { drawRoll, pitchRange, fmt } from './roll.js';
import { initSegments, drawTimeline } from './segments.js';
import { initMatches, runMatch } from './matches.js';
import { initPractice, refreshPracticeSegments } from './practice.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
export const player = new Player(video, $('accAudio'), $('vocAudio'));

// ---------------------------------------------------------------- projects
async function listProjects() {
  const list = await fetch('/api/projects').then((r) => r.json());
  const sel = $('projectSelect');
  sel.innerHTML = '<option value="">— open a project —</option>' +
    list.map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (${p.status})</option>`).join('');
  if (state.project) sel.value = state.project.id;
}
export const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

$('projectSelect').addEventListener('change', (e) => e.target.value && openProject(e.target.value));

// r1: the uploaded video starts process 1.
$('upload').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const fd = new FormData(); fd.append('video', file);
  $('empty').classList.add('hidden');
  showPipeline({ name: file.name, steps: [{ label: 'Uploading…', state: 'running' }] });
  const { id, error } = await fetch('/api/projects', { method: 'POST', body: fd }).then((r) => r.json());
  if (error) return alert(error);
  location.hash = id;
  openProject(id);
});

async function openProject(id) {
  let p = await fetch(`/api/projects/${id}`).then((r) => r.json());
  if (p.error) { alert(p.error); return; }
  $('empty').classList.add('hidden');
  location.hash = id;
  while (p.status === 'processing') {
    showPipeline(p);
    await new Promise((r) => setTimeout(r, 1000));
    p = await fetch(`/api/projects/${id}`).then((r) => r.json());
  }
  showPipeline(p);
  listProjects();
  if (p.status === 'ready') {
    $('pipeline').classList.add('hidden');
    composePracticeView(p);
  }
}

function showPipeline(p) {
  $('pipeline').classList.remove('hidden');
  $('workspace').classList.add('hidden');
  $('pipelineName').textContent = p.name;
  $('pipelineSteps').innerHTML = p.steps.map((s) =>
    `<li class="${s.state}"><span class="state">${s.state === 'running' ? '⏳ running' : s.state}</span>${escapeHtml(s.label)}` +
    `${s.ms ? ` <span class="info">${(s.ms / 1000).toFixed(1)} s</span>` : ''}${s.info ? `<span class="info">${escapeHtml(s.info)}</span>` : ''}</li>`).join('') +
    (p.status === 'error' ? '<li class="error"><span class="state">failed</span>Processing failed. Try another file.</li>' : '');
}

// ---------------------------------------------------------------- tool_2 compose (→ r8)
function composePracticeView(p) {
  state.project = p;
  state.segments = structuredClone(p.segments);
  state.segmentsSaved = structuredClone(p.segments);
  state.notes = p.notes;
  state.region = null; state.matches = null; state.selectedSegId = null;
  const base = `/files/${p.id}/`;
  video.src = base + p.files.source;
  $('accAudio').src = base + p.files.accompaniment;
  $('vocAudio').src = base + p.files.vocals;
  player.setTrack('mix');
  const { lo, hi } = pitchRange(p.notes);
  Object.assign(state.view, { t0: 0, span: Math.min(12, p.duration || 12), lo, hi, follow: true });
  state.practiceView = { duration: p.duration, files: p.files, player };
  $('workspace').classList.remove('hidden');
  changed('project');
}

// ---------------------------------------------------------------- transport
$('playBtn').addEventListener('click', () => (player.playing ? player.pause() : player.play()));
video.addEventListener('play', () => ($('playBtn').textContent = '❚❚ Pause'));
video.addEventListener('pause', () => ($('playBtn').textContent = '▶ Play'));
document.querySelectorAll('[data-track]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-track]').forEach((x) => x.classList.toggle('active', x === b));
  const wasPlaying = player.playing;
  player.setTrack(b.dataset.track);
  if (wasPlaying) player.play();
}));
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) {
    e.preventDefault(); player.playing ? player.pause() : player.play();
  }
});

// ---------------------------------------------------------------- tabs
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  document.querySelectorAll('.tabpanel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${t.dataset.tab}`));
  changed('tab');
}));
export function showTab(name) { document.querySelector(`.tab[data-tab="${name}"]`).click(); }

// ---------------------------------------------------------------- main piano roll (r8 view)
const roll = $('pianoroll');
let rollGeom = null;
let brush = null;

function drawMain() {
  if (!state.project) return;
  const v = state.view;
  const dur = state.project.duration || 1;
  if (v.follow && player.playing) {
    const t = player.time;
    if (t < v.t0 || t > v.t0 + v.span * 0.85) v.t0 = Math.max(0, Math.min(dur - v.span, t - v.span * 0.15));
  }
  rollGeom = drawRoll(roll, {
    t0: v.t0, t1: v.t0 + v.span, lo: v.lo, hi: v.hi,
    notes: state.notes, segments: state.segments, selectedSegId: state.selectedSegId,
    query: state.matches?.query?.length ? regionOfNotes(state.matches.query) : null,
    matches: state.matches?.matches, region: brush, playhead: player.time,
  });
  drawTimeline();
  $('timeLabel').textContent = `${fmt(player.time)} / ${fmt(dur)}`;
}
function regionOfNotes(ns) {
  return { start: ns[0].start, end: ns[ns.length - 1].end, midiLo: Math.min(...ns.map((n) => n.midi)), midiHi: Math.max(...ns.map((n) => n.midi)) };
}
(function loop() { if (!$('workspace').classList.contains('hidden')) drawMain(); requestAnimationFrame(loop); })();

// Process 3 — human select (r9): brush a time×pitch region.
roll.addEventListener('mousedown', (e) => {
  if (!rollGeom) return;
  const r = roll.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const start = { t: rollGeom.invX(x), m: rollGeom.invY(y), x, y };
  const move = (ev) => {
    const x2 = ev.clientX - r.left, y2 = ev.clientY - r.top;
    if (Math.abs(x2 - start.x) + Math.abs(y2 - start.y) < 5) return;
    const t2 = rollGeom.invX(x2), m2 = rollGeom.invY(y2);
    brush = { t0: Math.min(start.t, t2), t1: Math.max(start.t, t2), midiLo: Math.min(start.m, m2), midiHi: Math.max(start.m, m2) };
  };
  const up = () => {
    window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
    if (brush) {
      state.region = brush; brush = null;
      showTab('similar');
      runMatch();
    } else {
      player.seek(start.t);
    }
  };
  window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
});
roll.addEventListener('wheel', (e) => {
  if (!state.project) return;
  e.preventDefault();
  const v = state.view; const dur = state.project.duration;
  if (e.ctrlKey || e.metaKey) {
    const center = v.t0 + v.span / 2;
    v.span = Math.max(2, Math.min(dur, v.span * (e.deltaY > 0 ? 1.15 : 0.87)));
    v.t0 = center - v.span / 2;
  } else {
    v.t0 += ((e.deltaX || e.deltaY) / 400) * v.span;
  }
  v.t0 = Math.max(0, Math.min(Math.max(0, dur - v.span), v.t0));
  v.follow = false;
  clearTimeout(roll._f); roll._f = setTimeout(() => (v.follow = true), 4000);
}, { passive: false });

export function focusTime(t0, t1) {
  const v = state.view;
  if (t0 < v.t0 || t1 > v.t0 + v.span) v.t0 = Math.max(0, (t0 + t1) / 2 - v.span / 2);
}

onChange((what) => { if (what === 'project') { refreshPracticeSegments(); } });

initSegments();
initMatches();
initPractice();
listProjects().then(() => { if (location.hash.length > 1) openProject(location.hash.slice(1)); });
window.addEventListener('resize', () => changed('resize'));
