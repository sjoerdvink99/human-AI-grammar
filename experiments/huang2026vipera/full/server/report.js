// [tool_1 compose] bookmarked_evidence + notes → audit_report (self-contained multimodal HTML).
import { session } from './state.js';
import { countLabels, walk } from './tools.js';
import { colorFor } from '../public/palette.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Static stacked-bar SVG with the same encoding as the in-graph D3 chart. */
export function chartSvg(chart, prompts) {
  const W = 560, rowH = 26, left = 180, top = 8;
  const rows = chart.prompts.map(pid => {
    const r = chart.rows.filter(x => x.promptId === pid);
    return { label: prompts.find(p => p.id === pid)?.text ?? '', total: r.reduce((a, b) => a + b.count, 0), parts: chart.values.map(v => ({ v, n: r.find(x => x.value === v)?.count ?? 0 })) };
  });
  const H = top + rows.length * rowH + 30;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="sans-serif" font-size="11">`;
  rows.forEach((row, i) => {
    const y = top + i * rowH;
    s += `<text x="${left - 6}" y="${y + 15}" text-anchor="end">${esc(row.label.slice(0, 32))}</text>`;
    let x = left;
    for (const p of row.parts) {
      if (!p.n) continue;
      const w = (W - left - 10) * p.n / (row.total || 1);
      s += `<rect x="${x}" y="${y + 3}" width="${w}" height="${rowH - 8}" fill="${colorFor(chart.values, p.v)}" stroke="#fff"><title>${esc(p.v)}: ${p.n}</title></rect>`;
      if (w > 18) s += `<text x="${x + w / 2}" y="${y + 15}" text-anchor="middle" fill="#fff">${p.n}</text>`;
      x += w;
    }
  });
  let lx = left;
  const ly = top + rows.length * rowH + 14;
  for (const v of chart.values) {
    s += `<rect x="${lx}" y="${ly - 8}" width="10" height="10" fill="${colorFor(chart.values, v)}"/><text x="${lx + 14}" y="${ly + 1}">${esc(v)}</text>`;
    lx += 24 + v.length * 6.5;
  }
  return s + '</svg>';
}

export function composeReport() {
  const promptOf = id => session.prompts.find(p => p.id === id);
  const criteria = [];
  walk(session.graph, n => { if (n.type === 'attribute' && Object.keys(n.labels ?? {}).length) criteria.push(n); });

  const evidence = session.bookmarks.map((b, i) => {
    if (b.kind === 'image') {
      const img = session.images.find(x => x.id === b.ref);
      if (!img) return '';
      const labels = criteria.filter(n => n.labels[img.id]).map(n => `<li>${esc(n.name)}: <b>${esc(n.labels[img.id].value)}</b>${n.labels[img.id].source === 'human' ? ' (corrected)' : ''}</li>`).join('');
      return `<figure><img src="data:image/svg+xml;base64,${Buffer.from(img.svg).toString('base64')}" width="240" height="240"/>
        <figcaption><b>Evidence ${i + 1}.</b> Image #${img.index + 1} of “${esc(promptOf(img.promptId)?.text)}”<ul>${labels}</ul>${b.comment ? `<p class="c">${esc(b.comment)}</p>` : ''}</figcaption></figure>`;
    }
    const chart = countLabels(session.graph, b.ref, session.prompts);
    return `<figure class="wide">${chartSvg(chart, session.prompts)}
      <figcaption><b>Evidence ${i + 1}.</b> Distribution of “${esc(chart.name)}”${b.comment ? `<p class="c">${esc(b.comment)}</p>` : ''}</figcaption></figure>`;
  }).join('\n');

  const notes = esc(session.notes).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br/>')}</p>`).join('');
  const criteriaRows = criteria.map(n => `<tr><td>${esc(promptOf(n.promptId)?.text)}</td><td>${esc(n.name)}</td><td>${esc(n.values.join(', '))}</td><td>${n.origin}</td><td>${Object.keys(n.labels).length}</td></tr>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>Text-to-image audit report</title>
<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;color:#222;line-height:1.5}
figure{display:inline-block;vertical-align:top;margin:1rem;max-width:260px}figure.wide{max-width:600px;display:block}
img{border:1px solid #ddd;border-radius:6px}.c{background:#f6f6f2;padding:.4rem .6rem;border-left:3px solid #999}
table{border-collapse:collapse;font-size:.9rem}td,th{border:1px solid #ddd;padding:.3rem .5rem;text-align:left}</style></head><body>
<h1>Text-to-image audit report</h1><p><small>Generated ${new Date().toISOString()}</small></p>
<h2>Prompts audited</h2><ul>${session.prompts.map(p => `<li>“${esc(p.text)}” — ${p.count} images, model ${esc(p.model)}</li>`).join('')}</ul>
<h2>Findings</h2>${notes || '<p><i>No findings written.</i></p>'}
<h2>Evidence</h2>${evidence || '<p><i>No evidence bookmarked.</i></p>'}
<h2>Criteria evaluated</h2><table><tr><th>Prompt</th><th>Criterion</th><th>Values</th><th>Origin</th><th>Images labeled</th></tr>${criteriaRows}</table>
</body></html>`;
}
