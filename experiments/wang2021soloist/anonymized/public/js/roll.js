// tool_2 render helpers: piano-roll drawing shared by the practice view (r8),
// the reference roll (r13), and the feedback view (r21).
import { midiToName } from '/shared/analysis.js';

export const COLORS = {
  note: '#7cc4ff', seg: '#1c2433', segAlt: '#19202d', segSel: '#2f4a72', query: '#ffd166', match: '#ef8eff',
  'on-pitch': '#4cc38a', sharp: '#ff8a5b', flat: '#b18cff', missed: '#5d6475', user: '#ffffff', grid: '#232836', text: '#8d94a5',
};

export function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = Number(canvas.getAttribute('height'));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.height = h + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

export function pitchRange(notes, pad = 2) {
  if (!notes.length) return { lo: 55, hi: 75 };
  let lo = Infinity, hi = -Infinity;
  for (const n of notes) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
  lo = Math.floor(lo - pad); hi = Math.ceil(hi + pad);
  if (hi - lo < 12) { const c = (hi + lo) / 2; lo = Math.floor(c - 6); hi = Math.ceil(c + 6); }
  return { lo, hi };
}

/**
 * opts: {t0,t1,lo,hi, notes, noteColor?, segments?, selectedSegId?, region?, matches?, query?,
 *        contour? [{t,midi}], deviations?, playhead?, labelsLeft=true}
 */
export function drawRoll(canvas, o) {
  const { ctx, w, h } = setupCanvas(canvas);
  const L = o.labelsLeft === false ? 0 : 34;
  const X = (t) => L + ((t - o.t0) / (o.t1 - o.t0)) * (w - L);
  const Y = (m) => h - ((m - o.lo) / (o.hi - o.lo)) * h;
  ctx.clearRect(0, 0, w, h);
  // segment bands
  (o.segments || []).forEach((s, i) => {
    if (s.end < o.t0 || s.start > o.t1) return;
    ctx.fillStyle = s.id === o.selectedSegId ? COLORS.segSel : i % 2 ? COLORS.segAlt : COLORS.seg;
    ctx.fillRect(X(s.start), 0, X(s.end) - X(s.start), h);
  });
  // pitch grid (C lines labelled)
  ctx.font = '10px system-ui'; ctx.textBaseline = 'middle';
  const rowH = h / (o.hi - o.lo);
  const every = rowH >= 11 ? 1 : rowH >= 5 ? 2 : 12;
  for (let m = Math.ceil(o.lo); m <= o.hi; m++) {
    const pc = ((m % 12) + 12) % 12;
    const isC = pc === 0;
    ctx.strokeStyle = isC ? '#323a4b' : COLORS.grid; ctx.lineWidth = 1;
    if (isC || (o.hi - o.lo) < 30) { ctx.beginPath(); ctx.moveTo(L, Y(m)); ctx.lineTo(w, Y(m)); ctx.stroke(); }
    if (L && pc % every === 0 && Y(m) > 5 && Y(m) < h - 5) { ctx.fillStyle = COLORS.text; ctx.fillText(midiToName(m), 2, Y(m)); }
  }
  // deviation regions (r20)
  for (const d of o.deviations || []) {
    ctx.fillStyle = d.meanCents > 0 ? 'rgba(255,138,91,0.18)' : 'rgba(177,140,255,0.18)';
    ctx.fillRect(X(d.start), 0, Math.max(2, X(d.end) - X(d.start)), h);
  }
  // matches (r10) and query
  const box = (r, color, fill) => {
    const x = X(r.start ?? r.t0), x2 = X(r.end ?? r.t1);
    const y1 = Y((r.midiHi ?? r.hi) + 1), y2 = Y((r.midiLo ?? r.lo) - 1);
    ctx.fillStyle = fill; ctx.fillRect(x, y1, x2 - x, y2 - y1);
    ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.strokeRect(x, y1, x2 - x, y2 - y1);
  };
  for (const m of o.matches || []) box(m, COLORS.match, 'rgba(239,142,255,0.10)');
  if (o.query) box(o.query, COLORS.query, 'rgba(255,209,102,0.10)');
  // notes
  const nh = Math.max(3, Math.min(10, h / (o.hi - o.lo) * 0.8));
  (o.notes || []).forEach((n, i) => {
    if (n.end < o.t0 || n.start > o.t1) return;
    ctx.fillStyle = o.noteColor ? o.noteColor(n, i) : COLORS.note;
    const x = X(n.start);
    ctx.fillRect(x, Y(n.midi) - nh / 2, Math.max(2, X(n.end) - x), nh);
  });
  // user contour (r18 in r21)
  if (o.contour) {
    ctx.strokeStyle = COLORS.user; ctx.lineWidth = 1.6; ctx.beginPath();
    let pen = false; let lastT = -1;
    for (const p of o.contour) {
      if (p.midi == null || p.t - lastT > 0.05) pen = false;
      if (p.midi != null) { const x = X(p.t), y = Y(p.midi); pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; }
      lastT = p.t;
    }
    ctx.stroke();
  }
  // brush region being drawn (r9)
  if (o.region) {
    ctx.setLineDash([4, 3]); ctx.strokeStyle = COLORS.query;
    ctx.strokeRect(X(o.region.t0), Y(o.region.midiHi), X(o.region.t1) - X(o.region.t0), Y(o.region.midiLo) - Y(o.region.midiHi));
    ctx.setLineDash([]);
  }
  if (o.playhead != null && o.playhead >= o.t0 && o.playhead <= o.t1) {
    ctx.strokeStyle = '#ff5d5d'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(o.playhead), 0); ctx.lineTo(X(o.playhead), h); ctx.stroke();
  }
  return { X, Y, L, w, h, invX: (px) => o.t0 + ((px - L) / (w - L)) * (o.t1 - o.t0), invY: (py) => o.lo + ((h - py) / h) * (o.hi - o.lo) };
}

export const fmt = (t) => {
  if (!Number.isFinite(t)) return '0:00.0';
  const m = Math.floor(t / 60); const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};
