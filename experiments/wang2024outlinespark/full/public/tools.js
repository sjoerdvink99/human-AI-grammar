// Deterministic [tool …] steps from the design. Pure functions over application state.

export const uid = () => 'o' + Math.random().toString(36).slice(2, 9);

/** Walk an outline tree in reading order. */
export function walk(outline, fn, path = [], parent = null) {
  outline.forEach((node, index) => {
    fn(node, { path, parent, list: outline, index, level: path.length });
    walk(node.children, fn, [...path, node.title], node);
  });
}

export function findNode(outline, id) {
  let found = null;
  walk(outline, (node, ctx) => { if (node.id === id) found = { node, ...ctx }; });
  return found;
}

export function outlineToText(outline) {
  const lines = [];
  walk(outline, (n, { level }) => lines.push(`${'  '.repeat(level)}- ${n.title || '(untitled)'}`));
  return lines.join('\n');
}

/** Process 4 — [tool translate]: outline → outline_units (each item with its parent context). */
export function outlineToUnits(outline) {
  const units = [];
  walk(outline, (n, { path, level }) => {
    if (n.title.trim()) units.push({ id: n.id, title: n.title.trim(), path, level });
  });
  return units;
}

/** Process 3 — [tool modify]: insert chosen_topic into the outline at the requested position. */
export function insertTopic(outline, request, title) {
  const node = { id: uid(), title, children: [] };
  const list = request.parentId ? findNode(outline, request.parentId)?.node.children : outline;
  if (!list) return null;
  list.splice(Math.min(request.position, list.length), 0, node);
  return node;
}

/** Outputs (charts, tables) of the given cells, as slide visuals. */
export function visualsFor(cellIdxs, cells, max = 2) {
  const visuals = [];
  for (const i of cellIdxs) {
    for (const o of cells[i]?.outputs || []) {
      if (visuals.length >= max) return visuals;
      if (o.image) visuals.push({ cell: i, kind: 'chart', src: o.image });
      else if (o.html) visuals.push({ cell: i, kind: 'table', html: o.html });
    }
  }
  return visuals;
}

/** Process 4 — [tool compose]: titles + bullet_points + charts/tables → slides. */
export function composeSlides(units, matches, bullets, cells, options) {
  const mById = new Map(matches.map((m) => [m.unitId, m.cells]));
  const bById = new Map(bullets.map((b) => [b.id, b.bullets]));
  return units.map((u) => {
    const matched = mById.get(u.id) || [];
    const strong = matched.filter((c) => c.score >= options.minRelevance).map((c) => c.index);
    return {
      id: u.id,
      title: u.title,
      section: u.path.join(' › '),
      bullets: bById.get(u.id) || [],
      visuals: options.includeOutputs ? visualsFor(strong, cells) : [],
      layout: 'side',
      cells: matched.map((c) => c.index),                         // cell_matches
      scores: Object.fromEntries(matched.map((c) => [c.index, c.score])), // relevance_scores
      generatedFrom: matched.map((c) => c.index),
    };
  });
}

/** Process 5 — [tool modify]: replace a slide's bullets and visuals from its revised cell selection. */
export function updateSlideFromCells(slide, bullets, cells, options) {
  return {
    ...slide,
    prev: { bullets: slide.bullets, visuals: slide.visuals, generatedFrom: slide.generatedFrom },
    bullets,
    visuals: options.includeOutputs ? visualsFor(slide.cells, cells) : [],
    generatedFrom: [...slide.cells],
  };
}

/** Process 6 — [tool modify]: rearrange slides (and their titles/sections) to match the outline. */
export function reorderSlides(outline, slides) {
  const byId = new Map(slides.map((s) => [s.id, s]));
  const out = [];
  walk(outline, (n, { path }) => {
    const s = byId.get(n.id);
    if (s) out.push({ ...s, title: n.title, section: path.join(' › ') });
  });
  return out;
}

/** Process 7 — [tool modify]: synchronize the outline with slide edits. */
export const syncOutlineFromSlides = {
  title(outline, slideId, title) {
    const f = findNode(outline, slideId);
    if (f) f.node.title = title;
  },
  remove(outline, slideId) {
    const f = findNode(outline, slideId);
    if (f) f.list.splice(f.index, 1, ...f.node.children); // children move up to its place
  },
  /** Move the slide's outline item before/after the outline item of the neighbouring slide. */
  move(outline, slideId, neighbourId, where) {
    const a = findNode(outline, slideId);
    const b = findNode(outline, neighbourId);
    if (!a || !b) return;
    if (findNode(a.node.children, neighbourId)) return; // cannot move into own subtree
    a.list.splice(a.index, 1);
    const b2 = findNode(outline, neighbourId);
    b2.list.splice(b2.index + (where === 'after' ? 1 : 0), 0, a.node);
  },
};

/** Process 8 — [tool compose]: selected cells + bullet_points → outline_item + slide. */
export function composeSlideFromCells(selected, bullets, cells, keywords) {
  let title = '';
  for (const i of selected) {
    const c = cells[i];
    if (c?.type === 'markdown') {
      const line = c.source.split('\n').find((l) => l.trim());
      if (line) { title = line.replace(/^#+\s*/, '').replace(/[*_`]/g, '').trim(); break; }
    }
  }
  if (!title) {
    const kws = [...new Set(selected.flatMap((i) => keywords[i] || []))].slice(0, 3);
    title = kws.length ? kws.map((k) => k[0].toUpperCase() + k.slice(1)).join(', ') : `Cells ${selected.join(', ')}`;
  }
  if (title.length > 70) title = title.slice(0, 67) + '…';
  const outlineItem = { id: uid(), title, children: [] };
  const slide = {
    id: outlineItem.id, title, section: '', bullets, layout: 'side',
    visuals: visualsFor(selected, cells), cells: [...selected], scores: {}, generatedFrom: [...selected],
  };
  return { outlineItem, slide };
}
