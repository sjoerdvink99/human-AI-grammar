// [tool] parse an .ipynb into notebook_cells: code, markdown and output cells.
const join = (v) => (Array.isArray(v) ? v.join('') : String(v ?? ''));

export function parseNotebook(nb) {
  if (!nb || !Array.isArray(nb.cells)) throw new Error('Not a Jupyter notebook (missing "cells").');
  return nb.cells
    .filter((c) => c.cell_type === 'code' || c.cell_type === 'markdown')
    .map((c, index) => ({
      index,
      type: c.cell_type,
      source: join(c.source),
      outputs: (c.outputs || []).map(parseOutput).filter(Boolean),
    }));
}

function parseOutput(o) {
  if (o.output_type === 'stream') return { text: join(o.text) };
  if (o.output_type === 'error') return { text: `${o.ename}: ${o.evalue}` };
  const d = o.data || {};
  const out = {};
  if (d['image/png']) out.image = 'data:image/png;base64,' + join(d['image/png']).replace(/\s/g, '');
  else if (d['image/jpeg']) out.image = 'data:image/jpeg;base64,' + join(d['image/jpeg']).replace(/\s/g, '');
  else if (d['image/svg+xml']) out.image = 'data:image/svg+xml;utf8,' + encodeURIComponent(join(d['image/svg+xml']));
  if (d['text/html'] && /<table/i.test(join(d['text/html']))) out.html = sanitizeTable(join(d['text/html']));
  if (d['text/plain']) out.text = join(d['text/plain']);
  return Object.keys(out).length ? out : null;
}

/** Compact text view of a cell used inside model prompts. */
export function cellToPrompt(cell, maxChars = 1500) {
  let s = `### Cell ${cell.index} (${cell.type})\n${cell.source}`;
  for (const o of cell.outputs || []) {
    if (o.image) s += '\n[output: chart/image]';
    if (o.html) s += '\n[output: table]';
    if (o.text) s += '\n[output text]\n' + o.text.slice(0, 400);
  }
  return s.length > maxChars ? s.slice(0, maxChars) + '\n…(truncated)' : s;
}

/** Keep only the table markup of an HTML output (drops scripts, styles and event handlers). */
function sanitizeTable(html) {
  const m = html.match(/<table[\s\S]*<\/table>/i);
  return (m ? m[0] : '')
    .replace(/<(script|style|iframe|object)[\s\S]*?<\/\1>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}
