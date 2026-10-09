// Shared by server (r10 prompt, r20 report) and client (plan view): plan → SVG string.
export const ROOM_COLORS = {
  living: '#f6d7a7', kitchen: '#f3b49f', dining: '#f7c59f', bedroom: '#b8d8e8', bathroom: '#a8e0d1',
  study: '#d4c4f0', hall: '#e8e4dc', storage: '#d9d9d9', garage: '#cfcfcf', terrace: '#cde8b5', utility: '#e0d0c0',
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function planBounds(plan) {
  const pts = [...(plan.footprint || [])];
  for (const r of plan.rooms || []) pts.push({ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h });
  if (!pts.length) return { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** opts.scale: px per metre; opts.interactive adds data attributes and resize handles. */
export function planToSvg(plan, { scale = 30, pad = 1, interactive = false, viewBox } = {}) {
  const b = planBounds(plan);
  const vb = viewBox || { x: b.minX - pad, y: b.minY - pad, w: b.maxX - b.minX + 2 * pad, h: b.maxY - b.minY + 2 * pad };
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" width="${Math.round(vb.w * scale)}" height="${Math.round(vb.h * scale)}" font-family="Helvetica, Arial, sans-serif">`);
  parts.push(`<rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" fill="#fbfaf7"/>`);
  if (plan.footprint?.length) {
    const d = plan.footprint.map((p) => `${p.x},${p.y}`).join(' ');
    parts.push(`<polygon points="${d}" fill="#ffffff" stroke="#333" stroke-width="0.25" ${plan.envelope ? 'stroke-dasharray="0.5 0.3"' : ''}/>`);
  }
  for (const r of plan.rooms || []) {
    const fill = ROOM_COLORS[r.type] || '#eee';
    const data = interactive ? ` data-room="${esc(r.id)}" class="room"` : '';
    parts.push(`<g${data}><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${fill}" fill-opacity="0.85" stroke="#555" stroke-width="0.08"/>`);
    const fs = Math.max(0.3, Math.min(0.7, r.w / 7));
    parts.push(`<text x="${r.x + r.w / 2}" y="${r.y + r.h / 2}" font-size="${fs}" text-anchor="middle" fill="#222" pointer-events="none">${esc(r.name)}</text>`);
    parts.push(`<text x="${r.x + r.w / 2}" y="${r.y + r.h / 2 + fs * 1.2}" font-size="${fs * 0.75}" text-anchor="middle" fill="#555" pointer-events="none">${(r.w * r.h).toFixed(1)} m²</text>`);
    if (interactive) parts.push(`<rect class="handle" data-handle="${esc(r.id)}" x="${r.x + r.w - 0.4}" y="${r.y + r.h - 0.4}" width="0.4" height="0.4" fill="#333"/>`);
    parts.push('</g>');
  }
  for (const it of plan.items || []) {
    if (it.kind === 'door') parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="#fff" stroke="#a0522d" stroke-width="0.06"/>`);
    else if (it.kind === 'window') parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="#9ccfe8" stroke="#2a6f97" stroke-width="0.05"/>`);
    else {
      parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="0.1" fill="none" stroke="#444" stroke-width="0.05" pointer-events="none"/>`);
      parts.push(`<text x="${it.x + it.w / 2}" y="${it.y + it.h / 2 + 0.1}" font-size="0.28" text-anchor="middle" fill="#444" pointer-events="none">${esc(it.kind)}</text>`);
    }
  }
  parts.push('</svg>');
  return parts.join('');
}
