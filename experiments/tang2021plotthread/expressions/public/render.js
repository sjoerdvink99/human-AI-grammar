// Renders a layout (artifact visual) as SVG markup.
import { linePoints, HOLD } from './shared/layout.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function geometry(layout, { width = 900, thumb = false } = {}) {
  const padL = thumb ? 8 : 86, padR = thumb ? 8 : 24, padT = thumb ? 8 : 40, padB = thumb ? 8 : 24;
  const T = layout.timeframes;
  const colW = Math.max(thumb ? 10 : 64, (width - padL - padR) / T);
  const rowH = thumb ? Math.max(3, Math.min(8, 120 / (layout.metrics.height + 2))) : 20;
  const w = padL + padR + colW * T;
  const h = padT + padB + rowH * (layout.metrics.height + 1);
  return {
    padL, padT, colW, rowH, w, h,
    X: (x) => padL + x * colW,
    Y: (y) => padT + y * rowH,
    toData: (px, py) => [(px - padL) / colW, (py - padT) / rowH],
  };
}

export function pathD(G, pts) {
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${G.X(x).toFixed(1)},${G.Y(y).toFixed(1)}`).join('');
}

/**
 * @param layout layout to draw
 * @param script story script (names, colors, locations)
 * @param opts {width, thumb, interactive, highlight: Set<charId>}
 */
export function renderSVG(layout, script, opts = {}) {
  const G = geometry(layout, opts);
  const thumb = !!opts.thumb;
  const color = Object.fromEntries(script.characters.map((c) => [c.id, c.color]));
  const name = Object.fromEntries(script.characters.map((c) => [c.id, c.name]));
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${G.w.toFixed(0)} ${G.h.toFixed(0)}" width="${G.w.toFixed(0)}" height="${G.h.toFixed(0)}" class="storyline${thumb ? ' thumb' : ''}">`];
  parts.push(`<rect class="bg" x="0" y="0" width="${G.w}" height="${G.h}" fill="#fff"/>`);
  if (!thumb) {
    for (let t = 0; t < layout.timeframes; t++) {
      parts.push(`<text class="tick" x="${G.X(t + HOLD / 2)}" y="18" text-anchor="middle">t${t}</text>`);
      parts.push(`<line class="grid" x1="${G.X(t)}" x2="${G.X(t)}" y1="26" y2="${G.h - 8}"/>`);
    }
  }
  // sessions as soft boxes behind their members
  for (let t = 0; t < layout.timeframes; t++) {
    for (const g of layout.orders[t]) {
      if (g.members.length < 2 && thumb) continue;
      const ys = g.members.map((m) => layout.y[m][t]);
      const sess = script.sessions.find((s) => s.id === g.sid);
      const y0 = G.Y(Math.min(...ys)) - G.rowH * 0.4, y1 = G.Y(Math.max(...ys)) + G.rowH * 0.4;
      parts.push(`<rect class="session" x="${G.X(t) - 3}" y="${y0}" width="${G.colW * HOLD + 6}" height="${y1 - y0}" rx="${thumb ? 2 : 6}"/>`);
      if (!thumb && sess && sess.location && sess.start === t) parts.push(`<text class="loc" x="${G.X(t)}" y="${y0 - 3}">${esc(sess.location)}</text>`);
    }
  }
  for (const c of script.characters) {
    if (!layout.y[c.id]) continue;
    const segs = linePoints(layout, c.id);
    const hl = opts.highlight && opts.highlight.has(c.id);
    for (const seg of segs) {
      const d = pathD(G, seg);
      parts.push(`<path class="line${hl ? ' hl' : ''}" d="${d}" stroke="${color[c.id]}" stroke-width="${thumb ? 1.6 : 3}"/>`);
      if (opts.interactive) parts.push(`<path class="hit" d="${d}" data-char="${esc(c.id)}"/>`);
      if (!thumb) parts.push(`<text class="name" x="${G.X(seg[0][0]) - 6}" y="${G.Y(seg[0][1]) + 4}" text-anchor="end" fill="${color[c.id]}">${esc(name[c.id])}</text>`);
    }
  }
  parts.push('<g class="overlay"></g></svg>');
  return parts.join('');
}
