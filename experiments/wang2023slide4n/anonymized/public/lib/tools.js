// Deterministic [tool ...] steps of the design. Pure functions, shared by browser and server.
// Names follow the design identifiers (rN) so each step can be traced.

const PY_KEYWORDS = new Set(('False None True and as assert async await break class continue def del elif else except ' +
  'finally for from global if import in is lambda nonlocal not or pass raise return try while with yield ' +
  'print len range str int float list dict set tuple zip enumerate sorted sum min max abs round type isinstance open ' +
  'self super map filter any all bool object Exception ValueError KeyError').split(' '));

const asText = (v) => (Array.isArray(v) ? v.join('') : (v ?? '')).toString();

/** Strip string literals and comments so identifier analysis is not fooled by them. */
export function stripPython(src) {
  return src
    .replace(/("""|''')[\s\S]*?\1/g, ' ')
    .replace(/[rbfu]{0,2}("([^"\\\n]|\\.)*"|'([^'\\\n]|\\.)*')/gi, ' ""')
    .replace(/#.*$/gm, '');
}

function analyzePython(src) {
  const code = stripPython(src);
  const defines = new Set();
  for (const line of code.split('\n')) {
    let m;
    if ((m = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/))) defines.add(m[1]);
    if ((m = line.match(/^\s*class\s+([A-Za-z_]\w*)/))) defines.add(m[1]);
    if ((m = line.match(/^\s*import\s+(.+)$/))) {
      for (const part of m[1].split(',')) {
        const p = part.trim().split(/\s+as\s+/);
        defines.add((p[1] || p[0].split('.')[0]).trim());
      }
    }
    if ((m = line.match(/^\s*from\s+\S+\s+import\s+\(?([^)]+)\)?/))) {
      for (const part of m[1].split(',')) {
        const p = part.trim().split(/\s+as\s+/);
        if (p[0] && p[0] !== '*') defines.add((p[1] || p[0]).trim());
      }
    }
    if ((m = line.match(/^\s*for\s+(.+?)\s+in\s/))) m[1].split(/[,()\s]+/).filter(Boolean).forEach((v) => defines.add(v));
    if ((m = line.match(/\bas\s+([A-Za-z_]\w*)\s*:/))) defines.add(m[1]);
    // top-level and nested assignment targets: a = ..., a, b = ..., a += ..., a[...] = ... (mutates a)
    if ((m = line.match(/^\s*([A-Za-z_][\w\s,.\[\]'"]*?)\s*(?:[+\-*/%|&^]|\/\/|\*\*)?=(?!=)/))) {
      for (const t of m[1].split(',')) {
        const name = t.trim().match(/^[A-Za-z_]\w*/);
        if (name) defines.add(name[0]);
      }
    }
  }
  const uses = new Set();
  for (const m of code.matchAll(/(?<![.\w])([A-Za-z_]\w*)/g)) {
    if (!PY_KEYWORDS.has(m[1])) uses.add(m[1]);
  }
  return { defines: [...defines].filter((d) => !PY_KEYWORDS.has(d)), uses: [...uses] };
}

function normalizeOutputs(outputs = []) {
  const res = [];
  for (const o of outputs) {
    if (o.output_type === 'stream') res.push({ kind: 'text', mime: 'text/plain', data: asText(o.text) });
    else if (o.output_type === 'error') res.push({ kind: 'error', mime: 'text/plain', data: `${o.ename}: ${o.evalue}` });
    else if (o.data) {
      const d = o.data;
      if (d['image/png']) res.push({ kind: 'image', mime: 'image/png', data: asText(d['image/png']).replace(/\s/g, '') });
      else if (d['image/jpeg']) res.push({ kind: 'image', mime: 'image/jpeg', data: asText(d['image/jpeg']).replace(/\s/g, '') });
      else if (d['image/svg+xml']) res.push({ kind: 'image', mime: 'image/svg+xml', data: asText(d['image/svg+xml']) });
      else if (d['text/html']) res.push({ kind: 'table', mime: 'text/html', data: asText(d['text/html']), text: asText(d['text/plain']) });
      else if (d['text/plain']) res.push({ kind: 'text', mime: 'text/plain', data: asText(d['text/plain']) });
    }
  }
  return res;
}

/** r1 notebook (parsed .ipynb JSON) → tool extract → r2 cells* */
export function extractCells(notebook) {
  if (!notebook || !Array.isArray(notebook.cells)) throw new Error('Not a Jupyter notebook: missing "cells" array');
  return notebook.cells
    .filter((c) => c.cell_type === 'code' || c.cell_type === 'markdown')
    .map((c, index) => {
      const source = asText(c.source);
      const id = c.id || `cell-${index}`;
      const base = { id, index, type: c.cell_type, source, outputs: [], defines: [], uses: [] };
      if (c.cell_type === 'code') Object.assign(base, analyzePython(source), { outputs: normalizeOutputs(c.outputs) });
      return base;
    });
}

/** r2 cells* → tool match → r3 dependency graph */
export function matchDependencies(cells) {
  const nodes = cells.map((c) => ({ id: c.id, index: c.index, type: c.type, label: cellLabel(c) }));
  const edges = [];
  const lastDef = new Map();
  for (const c of cells) {
    if (c.type !== 'code') continue;
    const bySource = new Map();
    for (const u of c.uses) {
      const src = lastDef.get(u);
      if (src && src !== c.id) {
        if (!bySource.has(src)) bySource.set(src, []);
        bySource.get(src).push(u);
      }
    }
    for (const [source, vars] of bySource) edges.push({ source, target: c.id, kind: 'data', vars });
    for (const d of c.defines) lastDef.set(d, c.id);
  }
  // markdown cells describe the code cells that follow them until the next markdown cell
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].type !== 'markdown') continue;
    for (let j = i + 1; j < cells.length && cells[j].type === 'code'; j++) {
      edges.push({ source: cells[i].id, target: cells[j].id, kind: 'describes', vars: [] });
    }
  }
  return { nodes, edges };
}

export function cellLabel(c) {
  const first = c.source.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#!')) || '(empty)';
  const clean = c.type === 'markdown' ? first.replace(/^#+\s*/, '') : first;
  return clean.length > 42 ? clean.slice(0, 40) + '…' : clean;
}

/** Upstream data dependencies of a cell (used by the "select with dependencies" affordance). */
export function ancestors(graph, id) {
  const out = new Set();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    for (const e of graph.edges) if (e.kind === 'data' && e.target === cur && !out.has(e.source)) { out.add(e.source); stack.push(e.source); }
  }
  return [...out];
}

/** Layered layout for the r4 graph view: x = data-dependency depth, y = notebook order. */
export function layoutGraph(graph) {
  const depth = new Map();
  for (const n of [...graph.nodes].sort((a, b) => a.index - b.index)) {
    const preds = graph.edges.filter((e) => e.target === n.id && e.kind === 'data').map((e) => depth.get(e.source) ?? 0);
    depth.set(n.id, n.type === 'markdown' ? 0 : (preds.length ? Math.max(...preds) + 1 : 1));
  }
  return graph.nodes.map((n) => ({ ...n, layer: depth.get(n.id) }));
}

// ---------------------------------------------------------------- process 2

export const DETAIL_LEVELS = ['brief', 'standard', 'detailed'];
export const AUDIENCES = ['technical', 'non-technical', 'mixed'];

/** r6 deck spec: validated instruction record */
export function validateSpec(spec = {}) {
  const slideCount = Math.round(Number(spec.slideCount));
  return {
    audience: AUDIENCES.includes(spec.audience) ? spec.audience : 'mixed',
    purpose: String(spec.purpose || 'Present the analysis and its findings').slice(0, 500),
    slideCount: Number.isFinite(slideCount) ? Math.min(20, Math.max(2, slideCount)) : 6,
    detail: DETAIL_LEVELS.includes(spec.detail) ? spec.detail : 'standard',
    tone: String(spec.tone || 'clear and professional').slice(0, 100),
  };
}

/** r1 + r3 + r5 + r6 → tool extract → r7 codeCells*, r8 markdownCells*, r9 outputs* */
export function extractSelected(cells, selection) {
  const ids = new Set(selection.cellIds);
  const chosen = cells.filter((c) => ids.has(c.id));
  return {
    codeCells: chosen.filter((c) => c.type === 'code').map((c) => ({ cellId: c.id, source: c.source })),
    markdownCells: chosen.filter((c) => c.type === 'markdown').map((c) => ({ cellId: c.id, text: c.source })),
    outputs: chosen.flatMap((c) => c.outputs.map((o, i) => ({ cellId: c.id, outputIndex: i, ...o }))),
  };
}

/** r7 + r8 + r3 → tool match → r10 cellContexts*: explanatory prose matched to each selected code cell */
export function matchContexts(codeCells, markdownCells, graph, allCells) {
  const byId = new Map(allCells.map((c) => [c.id, c]));
  return codeCells.map(({ cellId }) => {
    const describing = graph.edges.filter((e) => e.kind === 'describes' && e.target === cellId).map((e) => e.source);
    const selectedMd = markdownCells.filter((m) => describing.includes(m.cellId)).map((m) => m.text);
    const otherMd = describing.filter((id) => !markdownCells.some((m) => m.cellId === id)).map((id) => byId.get(id)?.source || '');
    const text = [...selectedMd, ...otherMd].join('\n\n').trim();
    return { cellId, text };
  });
}

/** r8 + r10 → tool extract → r11 notebook context digest */
export function extractNotebookContext(allCells, markdownCells, maxChars = 4000) {
  const headings = allCells
    .filter((c) => c.type === 'markdown')
    .flatMap((c) => c.source.split('\n').filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.trim()));
  const title = (headings.find((h) => /^#\s/.test(h)) || headings[0] || 'Untitled notebook').replace(/^#+\s*/, '');
  const prose = markdownCells.map((m) => m.text.trim()).join('\n\n');
  const text = `Title: ${title}\nOutline:\n${headings.map((h) => '  ' + h).join('\n')}\n\nSelected prose:\n${prose || '(none)'}`;
  return text.length > maxChars ? text.slice(0, maxChars) + '…' : text;
}

/** Validate model_1 output (r12) against the selection: each code cell belongs to exactly one section. */
export function validateStoryline(raw, codeCells, spec) {
  const valid = new Set(codeCells.map((c) => c.cellId));
  const used = new Set();
  let sections = Array.isArray(raw?.sections) ? raw.sections : [];
  sections = sections.map((s) => ({
    heading: String(s.heading || 'Untitled section').slice(0, 90),
    goal: String(s.goal || '').slice(0, 300),
    cellIds: (Array.isArray(s.cellIds) ? s.cellIds : []).filter((id) => valid.has(id) && !used.has(id) && used.add(id)),
  }));
  const maxSections = spec.slideCount - 1; // the first slide is the title slide
  if (sections.length > maxSections) {
    const extra = sections.splice(maxSections);
    sections[maxSections - 1].cellIds.push(...extra.flatMap((s) => s.cellIds));
  }
  if (!sections.length) sections.push({ heading: 'Analysis', goal: '', cellIds: [] });
  const missing = codeCells.map((c) => c.cellId).filter((id) => !used.has(id));
  sections[sections.length - 1].cellIds.push(...missing);
  // keep notebook order inside a section
  const order = new Map(codeCells.map((c, i) => [c.cellId, i]));
  sections.forEach((s) => s.cellIds.sort((a, b) => order.get(a) - order.get(b)));
  return { title: String(raw?.title || 'Presentation').slice(0, 120), subtitle: String(raw?.subtitle || '').slice(0, 160), sections };
}

export const MAX_BULLETS = { brief: 3, standard: 4, detailed: 6 };

/** Validate model_2 output (r13): one slide text per section, bullet limits per detail level. */
export function validateNarrative(raw, storyline, spec) {
  const slides = Array.isArray(raw?.slides) ? raw.slides : [];
  const max = MAX_BULLETS[spec.detail];
  return {
    slides: storyline.sections.map((s, i) => {
      const r = slides[i] || {};
      return {
        heading: String(r.heading || s.heading).slice(0, 90),
        bullets: (Array.isArray(r.bullets) ? r.bullets : []).map((b) => String(b).slice(0, 200)).filter(Boolean).slice(0, max),
        notes: String(r.notes || '').slice(0, 1200),
      };
    }),
  };
}

/** r10 + r11 + r12 + r13 → tool compose → r14 slideTexts* */
export function composeSlideTexts(storyline, narrative) {
  const title = { slideId: 's0', kind: 'title', heading: storyline.title, bullets: storyline.subtitle ? [storyline.subtitle] : [], notes: '', cellIds: [] };
  return [title, ...storyline.sections.map((s, i) => ({
    slideId: `s${i + 1}`, kind: 'content', heading: narrative.slides[i].heading, bullets: narrative.slides[i].bullets,
    notes: narrative.slides[i].notes, cellIds: s.cellIds,
  }))];
}

/** Trim code for a slide: drop comments/blank lines and cap the length. */
export function trimCode(src, maxLines = 14) {
  const lines = src.split('\n').filter((l) => l.trim() && !/^\s*#/.test(l)).map((l) => l.replace(/\s+$/, ''));
  return lines.length > maxLines ? [...lines.slice(0, maxLines - 1), '# …'].join('\n') : lines.join('\n');
}

/** r7 + r14 → tool compose → r15 snippets*: one code snippet per slide that has code */
export function composeSnippets(codeCells, slideTexts) {
  const byId = new Map(codeCells.map((c) => [c.cellId, c.source]));
  return slideTexts
    .filter((s) => s.cellIds.some((id) => byId.has(id)))
    .map((s) => ({ slideId: s.slideId, cellIds: s.cellIds.filter((id) => byId.has(id)), code: trimCode(s.cellIds.map((id) => byId.get(id)).filter(Boolean).join('\n')) }));
}

/** Validate model_3 output (r16): exactly one explanation per snippet. */
export function validateExplanations(raw, snippets) {
  const list = Array.isArray(raw?.explanations) ? raw.explanations : [];
  return snippets.map((s, i) => {
    const hit = list.find((e) => e && e.slideId === s.slideId) || list[i] || {};
    return { slideId: s.slideId, text: String(hit.text || '').slice(0, 400) };
  });
}

export const LAYOUT_LABELS = ['title', 'bullets', 'code', 'figure', 'code-figure'];

/** r16 + r9 + r14 → tool assign → r17 layout label per slide */
export function assignLayouts(slideTexts, snippets, outputs) {
  return slideTexts.map((s) => {
    if (s.kind === 'title') return { slideId: s.slideId, label: 'title' };
    const hasCode = snippets.some((x) => x.slideId === s.slideId);
    const hasFigure = outputs.some((o) => s.cellIds.includes(o.cellId) && (o.kind === 'image' || o.kind === 'table'));
    const label = hasCode && hasFigure ? 'code-figure' : hasFigure ? 'figure' : hasCode ? 'code' : 'bullets';
    return { slideId: s.slideId, label };
  });
}

/** r16 + r9 + r17 + r14 → tool compose → r18 deck graph (deck → slides → elements) */
export function composeDeckGraph(slideTexts, snippets, explanations, outputs, labels) {
  return {
    id: 'deck', kind: 'deck',
    children: slideTexts.map((s) => {
      const label = labels.find((l) => l.slideId === s.slideId).label;
      const children = [{ kind: 'heading', content: s.heading }];
      if (s.bullets.length) children.push({ kind: 'bullets', content: s.bullets });
      const snip = snippets.find((x) => x.slideId === s.slideId);
      if (snip && (label === 'code' || label === 'code-figure')) {
        children.push({ kind: 'code', content: snip.code, sourceCellIds: snip.cellIds });
        const ex = explanations.find((e) => e.slideId === s.slideId);
        if (ex?.text) children.push({ kind: 'explanation', content: ex.text, sourceCellIds: snip.cellIds });
      }
      const fig = outputs.find((o) => s.cellIds.includes(o.cellId) && o.kind === 'image') ||
        outputs.find((o) => s.cellIds.includes(o.cellId) && o.kind === 'table');
      if (fig && (label === 'figure' || label === 'code-figure')) children.push({ kind: 'figure', content: { mime: fig.mime, data: fig.data }, sourceCellIds: [fig.cellId] });
      return { id: s.slideId, kind: 'slide', label, notes: s.notes, cellIds: s.cellIds, children };
    }),
  };
}

// Slide canvas is 960x540. Regions per layout label (x, y, w, h).
const REGIONS = {
  title: { heading: [80, 170, 800, 110], bullets: [80, 290, 800, 80] },
  bullets: { heading: [50, 30, 860, 70], bullets: [60, 120, 840, 380] },
  code: { heading: [50, 30, 860, 70], bullets: [50, 110, 400, 260], code: [480, 110, 430, 300], explanation: [480, 420, 430, 90] },
  figure: { heading: [50, 30, 860, 70], bullets: [50, 110, 360, 390], figure: [440, 110, 470, 390] },
  'code-figure': { heading: [50, 30, 860, 70], bullets: [50, 110, 420, 130], code: [50, 250, 420, 190], explanation: [50, 450, 420, 70], figure: [500, 110, 410, 400] },
};

/** r18 deck graph → tool translate → r19 deck (positioned visual elements) */
export function translateDeck(deckGraph) {
  return {
    slides: deckGraph.children.map((slide) => ({
      id: slide.id, layout: slide.label, notes: slide.notes, cellIds: slide.cellIds,
      elements: slide.children.map((el, i) => {
        const [x, y, w, h] = REGIONS[slide.label][el.kind] || [60, 60 + i * 40, 400, 60];
        return { id: `${slide.id}-e${i}`, kind: el.kind, content: el.content, sourceCellIds: el.sourceCellIds || [], x, y, w, h, updated: false };
      }),
    })),
  };
}

// ---------------------------------------------------------------- process 4

/** r21 layoutTemplates*: spatial region definitions */
export const LAYOUT_TEMPLATES = [
  { id: 'title-only', name: 'Title', regions: [{ kind: 'heading', x: 80, y: 200, w: 800, h: 110 }, { kind: 'text', x: 80, y: 320, w: 800, h: 60 }] },
  { id: 'title-body', name: 'Title + body', regions: [{ kind: 'heading', x: 50, y: 30, w: 860, h: 70 }, { kind: 'text', x: 60, y: 120, w: 840, h: 380 }] },
  { id: 'two-column', name: 'Two columns', regions: [{ kind: 'heading', x: 50, y: 30, w: 860, h: 70 }, { kind: 'text', x: 50, y: 120, w: 420, h: 380 }, { kind: 'text', x: 490, y: 120, w: 420, h: 380 }] },
  { id: 'text-code', name: 'Text + code', regions: [{ kind: 'heading', x: 50, y: 30, w: 860, h: 70 }, { kind: 'text', x: 50, y: 120, w: 380, h: 380 }, { kind: 'code', x: 450, y: 120, w: 460, h: 380 }] },
  { id: 'big-statement', name: 'Statement', regions: [{ kind: 'text', x: 120, y: 160, w: 720, h: 220 }] },
  { id: 'three-up', name: 'Three points', regions: [{ kind: 'heading', x: 50, y: 30, w: 860, h: 70 }, { kind: 'text', x: 50, y: 140, w: 270, h: 340 }, { kind: 'text', x: 345, y: 140, w: 270, h: 340 }, { kind: 'text', x: 640, y: 140, w: 270, h: 340 }] },
];

const PLACEHOLDER = { heading: 'Click to add title', text: 'Click to add text', code: '# code' };

/** r22 template id → tool translate → r23 custom slide */
export function translateTemplate(templateId, n = 1) {
  const t = LAYOUT_TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new Error(`Unknown template ${templateId}`);
  const id = `c${n}`;
  return {
    id, layout: t.id, notes: '', cellIds: [],
    elements: t.regions.map((r, i) => ({ id: `${id}-e${i}`, kind: r.kind, content: PLACEHOLDER[r.kind], sourceCellIds: [], x: r.x, y: r.y, w: r.w, h: r.h, updated: false })),
  };
}

// ---------------------------------------------------------------- process 5

/**
 * r1_2 + r19_2 + r5 → tool modify → r19_3.
 * Elements derived from cells whose code changed are recomputed deterministically; everything else,
 * including the user's manual edits, is kept.
 */
export function syncDeck(deck, newCells, selection) {
  const byId = new Map(newCells.map((c) => [c.id, c]));
  const selected = new Set(selection.cellIds);
  const changes = [];
  const slides = deck.slides.map((slide) => {
    const elements = slide.elements.map((el) => {
      if (!el.sourceCellIds?.length) return el;
      const cells = el.sourceCellIds.map((id) => byId.get(id)).filter((c) => c && selected.has(c.id));
      if (el.kind === 'code') {
        const code = trimCode(cells.filter((c) => c.type === 'code').map((c) => c.source).join('\n'));
        if (code !== el.content) { changes.push({ slideId: slide.id, elementId: el.id, kind: 'code' }); return { ...el, content: code, updated: true }; }
      }
      if (el.kind === 'figure') {
        const out = cells.flatMap((c) => c.outputs).find((o) => o.kind === 'image') || cells.flatMap((c) => c.outputs).find((o) => o.kind === 'table');
        if (out && out.data !== el.content.data) { changes.push({ slideId: slide.id, elementId: el.id, kind: 'figure' }); return { ...el, content: { mime: out.mime, data: out.data }, updated: true }; }
      }
      return el;
    });
    return elements.every((e, i) => e === slide.elements[i]) ? slide : { ...slide, elements };
  });
  // an explanation describes code that just changed: flag it so the user can review it
  for (const slide of slides) {
    if (!changes.some((c) => c.slideId === slide.id && c.kind === 'code')) continue;
    slide.elements = slide.elements.map((e) => (e.kind === 'explanation' ? { ...e, stale: true } : e));
  }
  return { deck: { ...deck, slides }, changes };
}

/** Write a modified cell source back into the notebook JSON (r1_1 → r1_2). */
export function updateNotebookCell(notebook, cellIndex, source) {
  const real = notebook.cells.filter((c) => c.cell_type === 'code' || c.cell_type === 'markdown');
  const target = real[cellIndex];
  const cells = notebook.cells.map((c) => (c === target ? { ...c, source } : c));
  return { ...notebook, cells };
}

/** Extract the first JSON object from a model reply. */
export function parseJsonReply(text) {
  const t = String(text).trim();
  try { return JSON.parse(t); } catch {}
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) { try { return JSON.parse(fenced[1]); } catch {} }
  const start = t.indexOf('{'), end = t.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error('Model reply contained no JSON object');
}
