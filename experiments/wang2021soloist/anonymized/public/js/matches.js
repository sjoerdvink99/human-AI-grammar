// Process 3 — tool_1 match (r9 → r10*) and tool_2 translate (r10* → r11 match map).
import { state, onChange } from './state.js';
import { setupCanvas, fmt, COLORS } from './roll.js';
import { matchPassages, midiToName } from '/shared/analysis.js';
import { player, focusTime } from './app.js';

const $ = (id) => document.getElementById(id);
let mapGeom = null;

export function runMatch() {
  if (!state.region) return;
  state.matches = matchPassages(state.notes, state.region, state.segments); // r10*
  renderMatchMap();
}

/** tool_2 translate (r10* → r11): overview strip of where similar passages occur, plus a ranked list. */
function renderMatchMap() {
  const m = state.matches;
  const info = $('queryInfo');
  if (!m) { info.textContent = 'No passage selected.'; $('matchList').innerHTML = ''; drawMap(); return; }
  if (m.query.length < 2) {
    info.textContent = 'Select at least two notes.';
  } else {
    const q = m.query;
    info.innerHTML = `Passage: <b>${q.length} notes</b> ${fmt(q[0].start)}–${fmt(q[q.length - 1].end)} · ${q.map((n) => midiToName(n.midi)).join(' ')}<br>` +
      `<b>${m.matches.length}</b> similar passage${m.matches.length === 1 ? '' : 's'} found.`;
  }
  $('matchList').innerHTML = m.matches.map((x, i) => {
    const sim = Math.round(100 * Math.max(0, 1 - x.distance / 1.2));
    const tr = Math.abs(x.transpose) < 0.5 ? 'same key' : `${x.transpose > 0 ? '+' : ''}${x.transpose} st`;
    return `<li data-i="${i}"><span class="mono">${fmt(x.start)}–${fmt(x.end)}</span><span>${x.segmentId ?? '—'}</span><span class="hint">${tr}</span><span>${sim}%</span></li>`;
  }).join('');
  $('matchList').querySelectorAll('li').forEach((li) => li.addEventListener('click', () => {
    const x = m.matches[+li.dataset.i];
    player.seek(x.start); focusTime(x.start, x.end);
  }));
  drawMap();
}

function drawMap() {
  const c = $('matchMap');
  if (c.offsetParent === null || !state.project) return;
  const { ctx, w, h } = setupCanvas(c);
  const dur = state.project.duration;
  const X = (t) => (t / dur) * w;
  mapGeom = { inv: (px) => (px / w) * dur };
  ctx.clearRect(0, 0, w, h);
  state.segments.forEach((s) => { ctx.fillStyle = '#1f2838'; ctx.fillRect(X(s.start), 18, X(s.end) - X(s.start), h - 30); });
  const m = state.matches;
  if (m) {
    for (const x of m.matches) {
      const a = Math.max(0.25, 1 - x.distance / 1.2);
      ctx.fillStyle = `rgba(239,142,255,${a})`;
      ctx.fillRect(X(x.start), 18, Math.max(3, X(x.end) - X(x.start)), h - 30);
    }
    if (m.query.length) {
      const q0 = m.query[0].start, q1 = m.query[m.query.length - 1].end;
      ctx.fillStyle = COLORS.query; ctx.fillRect(X(q0), 18, Math.max(3, X(q1) - X(q0)), h - 30);
    }
  }
  ctx.fillStyle = '#8d94a5'; ctx.font = '10px system-ui';
  ctx.fillText('0:00', 2, 10); ctx.textAlign = 'right'; ctx.fillText(fmt(dur), w - 2, 10); ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.query; ctx.fillRect(40, h - 9, 8, 8); ctx.fillStyle = '#8d94a5'; ctx.fillText('selected', 52, h - 2);
  ctx.fillStyle = COLORS.match; ctx.fillRect(110, h - 9, 8, 8); ctx.fillStyle = '#8d94a5'; ctx.fillText('similar (brighter = closer)', 122, h - 2);
}

export function initMatches() {
  $('matchMap').addEventListener('click', (e) => { if (mapGeom) { const t = mapGeom.inv(e.offsetX); player.seek(t); focusTime(t, t); } });
  onChange((w) => {
    if (w === 'project') { state.matches = null; renderMatchMap(); }
    if (w === 'segments' && state.matches) runMatch();
    if (w === 'tab' || w === 'resize') drawMap();
  });
}
