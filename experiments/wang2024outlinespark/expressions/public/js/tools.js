// Deterministic [tool ...] steps of the design. Pure functions, used by the browser
// app and by the node:test suite. Names follow the design's identifiers.

let counter = 0;
export const uid = (prefix) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

const joinSource = (s) => (Array.isArray(s) ? s.join('') : s || '');

/** .ipynb JSON -> notebook_cells (multimodal: source + text/image/html outputs). */
export function parseNotebook(nb) {
  if (!nb || !Array.isArray(nb.cells)) throw new Error('Not a Jupyter notebook (no "cells" array).');
  return nb.cells
    .filter((c) => c.cell_type === 'code' || c.cell_type === 'markdown')
    .map((c, index) => {
      const outputs = [];
      for (const o of c.outputs || []) {
        if (o.output_type === 'stream') outputs.push({ kind: 'text', data: joinSource(o.text) });
        else if (o.output_type === 'error') outputs.push({ kind: 'text', data: `${o.ename}: ${o.evalue}` });
        else if (o.data) {
          const d = o.data;
          if (d['image/png']) outputs.push({ kind: 'image', mime: 'image/png', data: joinSource(d['image/png']).replace(/\s/g, '') });
          else if (d['image/jpeg']) outputs.push({ kind: 'image', mime: 'image/jpeg', data: joinSource(d['image/jpeg']).replace(/\s/g, '') });
          else if (d['image/svg+xml']) outputs.push({ kind: 'image', mime: 'image/svg+xml', data: joinSource(d['image/svg+xml']) });
          else if (d['text/html']) outputs.push({ kind: 'html', data: joinSource(d['text/html']), text: joinSource(d['text/plain']) });
          else if (d['text/plain']) outputs.push({ kind: 'text', data: joinSource(d['text/plain']) });
        }
      }
      return { id: `c${index + 1}`, index, type: c.cell_type, source: joinSource(c.source), outputs };
    });
}

/** Strip image payloads before sending cells to the model (text-only prompts). */
export const cellsForModel = (cells) =>
  cells.map((c) => ({ ...c, outputs: c.outputs.map((o) => (o.kind === 'image' ? { kind: 'image' } : o)) }));

export const imageSrc = (o) =>
  o.mime === 'image/svg+xml' ? `data:image/svg+xml;utf8,${encodeURIComponent(o.data)}` : `data:${o.mime};base64,${o.data}`;

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// ---------- Process 1: [tool compose] cells + cell_keywords -> notebook_overview ----------
/** Returns an SVG string: one row per cell, bar length ~ source size, coloured by type,
 *  a dot for figure outputs, and the cell keyword. Rows carry data-cell-id for interaction. */
export function composeNotebookOverview(cells, keywords = {}, { selected = [], highlighted = {}, width = 300 } = {}) {
  const rowH = 18;
  const barMax = 70;
  const maxLines = Math.max(1, ...cells.map((c) => c.source.split('\n').length));
  const sel = new Set(selected);
  const rows = cells.map((c, i) => {
    const y = i * rowH;
    const lines = c.source.split('\n').length;
    const w = 8 + (barMax - 8) * Math.sqrt(lines / maxLines);
    const fill = c.type === 'code' ? '#3b6fd8' : '#9aa3b2';
    const hasFig = c.outputs.some((o) => o.kind === 'image');
    const hasTable = c.outputs.some((o) => o.kind === 'html');
    const score = highlighted[c.id];
    const kw = keywords[c.id] || (c.type === 'markdown' ? c.source.replace(/^#+\s*/, '').split('\n')[0].slice(0, 30) : '…');
    return `<g class="ov-row${sel.has(c.id) ? ' selected' : ''}${score != null ? ' matched' : ''}" data-cell-id="${c.id}" transform="translate(0,${y})">
  <rect class="ov-bg" x="0" y="0" width="${width}" height="${rowH}" />
  <text class="ov-idx" x="2" y="13">${i + 1}</text>
  <rect x="22" y="4" width="${w.toFixed(1)}" height="10" rx="2" fill="${fill}" />
  ${hasFig ? `<circle cx="${(26 + w).toFixed(1)}" cy="9" r="3.5" class="ov-fig"><title>figure output</title></circle>` : ''}
  ${hasTable ? `<rect x="${(hasFig ? 32 : 24) + w}" y="5.5" width="7" height="7" class="ov-table"><title>table output</title></rect>` : ''}
  <text class="ov-kw" x="${22 + barMax + 18}" y="13">${esc(kw)}</text>
  ${score != null ? `<rect x="${width - 34}" y="6" width="${(30 * score).toFixed(1)}" height="6" class="ov-score"><title>relevance ${score.toFixed(2)}</title></rect>` : ''}
</g>`;
  });
  return `<svg class="overview-svg" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${cells.length * rowH}" viewBox="0 0 ${width} ${cells.length * rowH}">${rows.join('')}</svg>`;
}

// ---------- outline (graph medium: a tree) ----------
export const emptyOutline = () => ({ id: 'root', title: 'root', children: [] });
export const newNode = (title) => ({ id: uid('n'), title, children: [] });

export function findNode(tree, id, parent = null) {
  if (tree.id === id) return { node: tree, parent };
  for (const ch of tree.children) {
    const r = findNode(ch, id, tree);
    if (r) return r;
  }
  return null;
}

export const cloneOutline = (o) => JSON.parse(JSON.stringify(o));

// ---------- Process 3: [tool modify] outline + chosen_topic -> outline ----------
export function insertTopic(outline, chosenTopic, positionId) {
  const next = cloneOutline(outline);
  const target = positionId && positionId !== 'root' ? findNode(next, positionId)?.node : null;
  (target || next).children.push(newNode(chosenTopic));
  return next;
}

// ---------- Process 4: [tool translate] outline + slide_options -> outline_units ----------
/** Every leaf of the outline becomes one unit (= one slide). */
export function translateOutlineToUnits(outline) {
  const units = [];
  const walk = (node, path) => {
    for (const ch of node.children) {
      const p = [...path, ch.title];
      if (ch.children.length) walk(ch, p);
      else units.push({ unitId: ch.id, outlineNodeId: ch.id, title: ch.title, path: p });
    }
  };
  walk(outline, []);
  return units;
}

// ---------- Process 4: [tool compose] units + cell_matches + bullet_points -> slides ----------
export function composeSlides(units, matches, bulletsByUnit, cells) {
  return units.map((u) => composeSlide(u, matches[u.unitId] || [], bulletsByUnit[u.unitId] || [], cells));
}

export function figureFor(cellIds, cells) {
  for (const id of cellIds) {
    const c = cells.find((x) => x.id === id);
    const img = c?.outputs.find((o) => o.kind === 'image');
    if (img) return { cellId: id, mime: img.mime, data: img.data };
  }
  return null;
}

export function composeSlide(unit, match, bullets, cells) {
  const cellIds = match.map((m) => m.cellId);
  return {
    id: uid('s'),
    outlineNodeId: unit.outlineNodeId,
    title: unit.title,
    section: unit.path.length > 1 ? unit.path[0] : '',
    bullets,
    cellMatches: match, // cell_matches + relevance_scores
    figure: figureFor(cellIds, cells),
  };
}

// ---------- Process 5: [tool modify] slides + bullet_points_2 -> slides_2 ----------
export function updateSlideBullets(slides, slideId, bullets, cells) {
  return slides.map((s) => (s.id === slideId ? { ...s, bullets, figure: figureFor(s.cellMatches.map((m) => m.cellId), cells), stale: false } : s));
}

// ---------- Process 6: [tool modify] outline_2 -> slides_3 ----------
/** Bring the deck in line with the edited outline: titles, sections, order, added and removed units. */
export function syncSlidesFromOutline(outline, slides) {
  const units = translateOutlineToUnits(outline);
  const byNode = new Map(slides.map((s) => [s.outlineNodeId, s]));
  return units.map((u) => {
    const s = byNode.get(u.outlineNodeId);
    const section = u.path.length > 1 ? u.path[0] : '';
    if (s) return { ...s, title: u.title, section };
    return { id: uid('s'), outlineNodeId: u.outlineNodeId, title: u.title, section, bullets: [], cellMatches: [], figure: null, stale: true };
  });
}

// ---------- Process 7: [tool modify] slides_4 -> outline_3 ----------
/** Bring the outline in line with the edited deck: titles, deletions, order within a parent. */
export function syncOutlineFromSlides(outline, slides) {
  const next = cloneOutline(outline);
  const order = new Map(slides.map((s, i) => [s.outlineNodeId, i]));
  const titles = new Map(slides.map((s) => [s.outlineNodeId, s.title]));
  const rank = (n) => {
    if (!n.children.length) return order.get(n.id) ?? Infinity;
    return Math.min(...n.children.map(rank));
  };
  const walk = (node) => {
    node.children = node.children.filter((ch) => {
      if (ch.children.length) {
        walk(ch);
        return ch.children.length > 0; // a section whose slides were all deleted goes too
      }
      return order.has(ch.id);
    });
    for (const ch of node.children) if (titles.has(ch.id)) ch.title = titles.get(ch.id);
    node.children.sort((a, b) => rank(a) - rank(b));
  };
  walk(next);
  return next;
}

// ---------- Process 8: [tool compose] selected_cells + bullet_points_3 -> outline_item + slide ----------
export function composeSlideFromCells(outline, slides, selectedCellIds, { title, bullets }, cells) {
  const outlineItem = newNode(title);
  const nextOutline = cloneOutline(outline);
  nextOutline.children.push(outlineItem);
  const slide = {
    id: uid('s'),
    outlineNodeId: outlineItem.id,
    title,
    section: '',
    bullets,
    cellMatches: selectedCellIds.map((cellId) => ({ cellId, score: 1 })),
    figure: figureFor(selectedCellIds, cells),
  };
  return { outline: nextOutline, slides: [...slides, slide], outlineItem, slide };
}
