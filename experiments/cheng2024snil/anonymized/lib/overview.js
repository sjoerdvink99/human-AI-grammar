// Process 3 — r24 + r3 -> [tool_5 translate] -> r26 -> [human select] -> r27 -> [tool_5 extract] -> r28

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = (s) => String(s).toLowerCase().replace(/_/g, ' ');

/** Where each column is used in the report r24: chart roles and text mentions. */
export function columnUsage(r24, column) {
  const uses = [];
  for (const s of r24?.content?.sections || []) {
    const roles = [];
    const sp = s.spec || {};
    if (sp.x === column) roles.push('x axis');
    if (sp.y === column) roles.push('y value');
    if (sp.color === column) roles.push('color');
    if (sp.filter?.field === column) roles.push('filter');
    const mentioned = new RegExp(`\\b${norm(column).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(norm(s.narrative));
    if (roles.length || mentioned) uses.push({ sectionId: s.id, heading: s.heading, chartRoles: roles, mentionedInText: mentioned });
  }
  return uses;
}

/** tool_5 translate: column profile table r3 -> overview visual r26 (SVG with clickable cards). */
export function renderOverview(r3, r24) {
  const cardW = 200;
  const cardH = 120;
  const cols = 3;
  const W = cols * (cardW + 12) + 12;
  const H = Math.ceil(r3.rows.length / cols) * (cardH + 12) + 12;
  const cards = r3.rows.map((p, i) => {
    const x = 12 + (i % cols) * (cardW + 12);
    const y = 12 + Math.floor(i / cols) * (cardH + 12);
    const used = columnUsage(r24, p.column).length > 0;
    let mini = '';
    if (p.histogram) {
      const max = Math.max(...p.histogram);
      const bw = (cardW - 20) / p.histogram.length;
      mini = p.histogram.map((n, j) => `<rect x="${10 + j * bw}" y="${cardH - 10 - (n / max) * 50}" width="${bw - 2}" height="${(n / max) * 50}" fill="#7a9cc6"/>`).join('');
      mini += `<text x="10" y="54" font-size="10" fill="#666">${esc(p.min)} – ${esc(p.max)} · mean ${esc(p.mean)}</text>`;
    } else if (p.top) {
      const top = p.top.slice(0, p.type === 'temporal' ? 12 : 5);
      const max = Math.max(...top.map((t) => t.n));
      if (p.type === 'temporal') {
        mini = `<text x="10" y="54" font-size="10" fill="#666">${esc(p.min)} → ${esc(p.max)} (${p.distinct} periods)</text>`;
      } else {
        mini = top.map((t, j) => `<rect x="10" y="${48 + j * 13}" width="${((cardW - 110) * t.n) / max}" height="10" fill="#e0a458"/><text x="${cardW - 95}" y="${57 + j * 13}" font-size="10" fill="#444">${esc(String(t.value).slice(0, 14))}</text>`).join('');
      }
    }
    return `<g class="ov-card" data-column="${esc(p.column)}" transform="translate(${x},${y})" style="cursor:pointer"><rect width="${cardW}" height="${cardH}" rx="8" fill="#fff" stroke="${used ? '#2d6a4f' : '#ccc'}" stroke-width="${used ? 2.5 : 1}"/><text x="10" y="20" font-size="13" font-weight="600" fill="#222">${esc(p.column)}</text><text x="10" y="36" font-size="10" fill="#888">${esc(p.type)} · ${p.distinct} distinct${p.missing ? ` · ${p.missing} missing` : ''}</text>${used ? `<text x="${cardW - 10}" y="20" font-size="10" text-anchor="end" fill="#2d6a4f">in report</text>` : ''}${mini}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="overview" font-family="system-ui, sans-serif">${cards}</svg>`;
}

/** tool_5 extract: selected column r27 -> column detail record r28. */
export function columnDetail(r27, r3, r24) {
  const p = r3.rows.find((row) => row.column === r27);
  if (!p) throw new Error(`unknown column "${r27}"`);
  const { histogram, ...stats } = p;
  return { ...stats, usedIn: columnUsage(r24, r27) };
}
