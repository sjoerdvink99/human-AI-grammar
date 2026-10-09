// Process 8 [tool_3 translate]: tracker_counts -> tracker_charts (one step chart per notification).
import { esc, fmtT } from './dashboard.js';

export function trackerChart(rows, id, { w = 360, h = 70, end = 50 } = {}) {
  const pts = rows.filter((r) => r.counts[id] != null).map((r) => [r.t, r.counts[id]]);
  if (!pts.length) return '<div class="muted small">no data yet</div>';
  const maxY = Math.max(3, ...pts.map((p) => p[1]));
  const pad = { l: 22, r: 6, t: 6, b: 16 };
  const x = (t) => pad.l + (t / end) * (w - pad.l - pad.r);
  const y = (v) => h - pad.b - (v / maxY) * (h - pad.t - pad.b);
  let d = `M${x(pts[0][0])},${y(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) d += `H${x(pts[i][0])}V${y(pts[i][1])}`;
  const lastPt = pts[pts.length - 1];
  const area = `${d}H${x(lastPt[0])}V${y(0)}H${x(pts[0][0])}Z`;
  const ticks = [0, Math.round(maxY / 2), maxY];
  return `<svg width="100%" viewBox="0 0 ${w} ${h}" role="img" aria-label="matching students over time">
    ${ticks.map((v) => `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef0f3"/><text x="${pad.l - 4}" y="${y(v) + 3}" font-size="9" text-anchor="end" fill="#868e96">${v}</text>`).join('')}
    ${[0, 10, 20, 30, 40, 50].filter((t) => t <= end).map((t) => `<text x="${x(t)}" y="${h - 3}" font-size="9" text-anchor="middle" fill="#868e96">${t}m</text>`).join('')}
    <path d="${area}" fill="rgba(59,91,219,.12)"/>
    <path d="${d}" fill="none" stroke="#3b5bdb" stroke-width="1.8"/>
    <circle cx="${x(lastPt[0])}" cy="${y(lastPt[1])}" r="3" fill="#3b5bdb"/>
  </svg>`;
}

export function renderTrackers(el, state, describe) {
  const notes = [...state.active_notifications, ...state.manual_notifications];
  if (!notes.length) { el.innerHTML = '<div class="muted">No notifications yet. Activate a suggestion or create one with “+ New notification”; each is tracked here.</div>'; return; }
  const rows = state.tracker_counts.rows;
  const last = rows[rows.length - 1];
  el.innerHTML = `<h3>Matching students over time</h3>` + notes.map((n) => {
    const studs = (last?.students[n.id] || []).map((s) => state.meta.students[s].name);
    return `<div class="tracker">
      <div class="head"><div><b>${esc(n.name)}</b><span class="kind">${n.kind}</span><div class="small muted">${esc(describe(n))}</div></div>
      <div class="count">${last?.counts[n.id] ?? 0}</div></div>
      ${trackerChart(rows, n.id, { end: state.clock.end })}
      <div class="small muted">${studs.length ? `Now: ${esc(studs.join(', '))}` : 'Nobody matches now'} · since ${fmtT(n.createdAt)}</div>
    </div>`;
  }).join('');
}
