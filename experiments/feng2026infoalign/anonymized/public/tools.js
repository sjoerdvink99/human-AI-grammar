// Deterministic [tool …] steps from design.json. Pure functions, used by the browser and by node:test.

export const CANVAS_W = 800;
const M = 40; // outer margin
const GAP = 20;
const PAD = 16;

export const FONT_STACKS = {
  'sans-serif': "Inter, 'Helvetica Neue', Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  rounded: "Nunito, 'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif",
  monospace: "'JetBrains Mono', Menlo, Consolas, monospace",
  condensed: "'Arial Narrow', 'Roboto Condensed', sans-serif",
};

// ---------- text metrics (approximate, shared by layout and compose) ----------
export function wrapText(text, width, fontSize) {
  const charW = fontSize * 0.55;
  const maxChars = Math.max(4, Math.floor(width / charW));
  const lines = [];
  let line = '';
  let lineStart = 0;
  let pos = 0;
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const idx = text.indexOf(word, pos);
    pos = idx + word.length;
    if (!line) { line = word; lineStart = idx; continue; }
    if ((line + ' ' + word).length <= maxChars) line += ' ' + word;
    else { lines.push({ text: line, start: lineStart }); line = word; lineStart = idx; }
  }
  if (line) lines.push({ text: line, start: lineStart });
  return lines;
}

const T = {
  heading: { size: 19, lh: 25 },
  body: { size: 13.5, lh: 19 },
  fact: { size: 13, lh: 18 },
  icon: 34,
};

function factBlockHeight(fact, w) {
  const lines = wrapText(fact.text, w - 2 * PAD - T.icon - 10, T.fact.size).length;
  return Math.max(T.icon, lines * T.fact.lh) + 10;
}
export function sectionHeight(section, facts, w) {
  const h = wrapText(section.heading, w - 2 * PAD, T.heading.size).length * T.heading.lh;
  const b = wrapText(section.text, w - 2 * PAD, T.body.size).length * T.body.lh;
  const f = facts.reduce((s, fact) => s + factBlockHeight(fact, w), 0);
  return PAD + h + 6 + b + (facts.length ? 10 : 0) + f + PAD;
}

const words = (t) => String(t || '').split(/\s+/).filter(Boolean).length;

// ---------- P5 [tool_1 evaluate] -> r13 content_metrics (evaluation record) ----------
export function evaluateContent({ sections, outline, facts, keywords, icons, illustrations, style_spec }) {
  const linkTypes = { sequence: 0, cause: 0, contrast: 0, elaboration: 0 };
  for (const l of outline?.links || []) if (l.source !== 'title') linkTypes[l.type] = (linkTypes[l.type] || 0) + 1;
  const factsPer = sections.map((s) => facts.filter((f) => f.sectionId === s.id).length);
  const sectionWords = sections.map((s) => words(s.text));
  const iconIds = new Set((icons || []).filter((i) => i.svg).map((i) => i.factId));
  const kwOk = (keywords || []).filter((k) => {
    const f = facts.find((x) => x.id === k.factId);
    return f && f.text.toLowerCase().includes(String(k.keyword).toLowerCase());
  }).length;
  const warnings = [];
  sections.forEach((s, i) => {
    if (sectionWords[i] > 45) warnings.push(`Section "${s.heading}" text is long (${sectionWords[i]} words); consider shortening.`);
    if (!factsPer[i]) warnings.push(`Section "${s.heading}" has no facts.`);
  });
  facts.forEach((f) => { if (!iconIds.has(f.id)) warnings.push(`Fact ${f.id} has no icon.`); });
  if (keywords?.length && kwOk < keywords.length) warnings.push(`${keywords.length - kwOk} keyword(s) no longer occur in their fact text and will not be highlighted.`);
  if (!(illustrations || []).length) warnings.push('No illustrations; layouts will omit illustration slots.');
  const nonRoot = Object.values(linkTypes).reduce((a, b) => a + b, 0);
  return {
    sectionCount: sections.length,
    factCount: facts.length,
    maxFactsPerSection: Math.max(0, ...factsPer),
    avgSectionWords: sections.length ? Math.round(sectionWords.reduce((a, b) => a + b, 0) / sections.length) : 0,
    totalWords: sectionWords.reduce((a, b) => a + b, 0) + facts.reduce((s, f) => s + words(f.text), 0),
    iconCoverage: facts.length ? iconIds.size / facts.length : 0,
    keywordCoverage: facts.length ? kwOk / facts.length : 0,
    illustrationCount: (illustrations || []).length,
    linkTypes,
    sequenceShare: nonRoot ? (linkTypes.sequence + linkTypes.cause) / nonRoot : 0,
    contrastShare: nonRoot ? linkTypes.contrast / nonRoot : 0,
    title: style_spec?.title || '',
    warnings,
  };
}

// ---------- P5 [tool_2 generate] -> r14 layout_candidates* (spatial) ----------
export const TEMPLATES = ['stack', 'grid2', 'timeline', 'cards3', 'split'];
const TEMPLATE_NAMES = { stack: 'Vertical stack', grid2: 'Two-column grid', timeline: 'Zigzag timeline', cards3: 'Three-column cards', split: 'Split comparison' };

function headerRegions(metrics, illustrations) {
  const regions = [];
  const hasIl = illustrations.length > 0;
  const textW = hasIl ? CANVAS_W - 2 * M - 240 : CANVAS_W - 2 * M;
  regions.push({ role: 'title', x: M, y: M, w: textW, h: 0 });
  regions.push({ role: 'subtitle', x: M, y: 0, w: textW, h: 0 });
  if (hasIl) regions.push({ role: 'illustration', ref: illustrations[0].id, x: CANVAS_W - M - 220, y: M, w: 220, h: 165 });
  return { regions, textW, hasIl };
}

function placeHeader(regions, textW, hasIl, title, subtitle) {
  const titleLines = wrapText(title, textW, 34).length;
  const subLines = wrapText(subtitle || ' ', textW, 16).length;
  regions[0].h = titleLines * 40;
  regions[1].y = M + regions[0].h + 8;
  regions[1].h = subLines * 22;
  const textBottom = regions[1].y + regions[1].h;
  return Math.max(textBottom, hasIl ? M + 165 : 0) + 30;
}

function factsOf(facts, sid) { return facts.filter((f) => f.sectionId === sid); }

function columns(sections, facts, y0, n) {
  const colW = (CANVAS_W - 2 * M - (n - 1) * GAP) / n;
  const regions = [];
  let y = y0;
  for (let i = 0; i < sections.length; i += n) {
    const row = sections.slice(i, i + n);
    const hs = row.map((s) => sectionHeight(s, factsOf(facts, s.id), colW));
    const rowH = Math.max(...hs);
    row.forEach((s, j) => regions.push({ role: 'section', ref: s.id, x: M + j * (colW + GAP), y, w: colW, h: rowH }));
    y += rowH + GAP;
  }
  return { regions, bottom: y };
}

function layoutBody(template, sections, facts, y0) {
  const fullW = CANVAS_W - 2 * M;
  if (template === 'stack') {
    const regions = [];
    let y = y0;
    for (const s of sections) {
      const h = sectionHeight(s, factsOf(facts, s.id), fullW);
      regions.push({ role: 'section', ref: s.id, x: M, y, w: fullW, h });
      y += h + GAP;
    }
    return { regions, bottom: y };
  }
  if (template === 'grid2') return columns(sections, facts, y0, 2);
  if (template === 'cards3') return columns(sections, facts, y0, 3);
  if (template === 'timeline') {
    const w = (fullW - 60) / 2;
    const regions = [];
    let y = y0;
    let lastBottom = [y0, y0];
    sections.forEach((s, i) => {
      const side = i % 2;
      const h = sectionHeight(s, factsOf(facts, s.id), w);
      const top = Math.max(y, lastBottom[side]);
      const x = side === 0 ? M : M + w + 60;
      regions.push({ role: 'section', ref: s.id, x, y: top, w, h });
      regions.push({ role: 'marker', ref: s.id, x: CANVAS_W / 2 - 9, y: top + 18, w: 18, h: 18 });
      lastBottom[side] = top + h + GAP;
      y = top + 50; // stagger
    });
    const bottom = Math.max(...lastBottom);
    regions.unshift({ role: 'connector', x: CANVAS_W / 2 - 2, y: y0, w: 4, h: bottom - y0 - GAP });
    return { regions, bottom };
  }
  if (template === 'split') {
    const w = (fullW - 41) / 2;
    const regions = [];
    const bottoms = [y0, y0];
    sections.forEach((s, i) => {
      const side = i % 2;
      const h = sectionHeight(s, factsOf(facts, s.id), w);
      regions.push({ role: 'section', ref: s.id, x: side === 0 ? M : M + w + 41, y: bottoms[side], w, h });
      bottoms[side] += h + GAP;
    });
    const bottom = Math.max(...bottoms);
    regions.unshift({ role: 'divider', x: CANVAS_W / 2 - 1, y: y0, w: 2, h: bottom - y0 - GAP });
    return { regions, bottom };
  }
  throw new Error(`Unknown template ${template}`);
}

function templateFit(template, m) {
  const n = m.sectionCount;
  switch (template) {
    case 'stack': return 0.5 + (n <= 4 ? 0.25 : -0.1) + (m.avgSectionWords > 35 ? 0.15 : 0);
    case 'grid2': return 0.55 + (n % 2 === 0 ? 0.2 : 0) + (m.avgSectionWords <= 40 ? 0.1 : -0.1);
    case 'timeline': return 0.35 + 0.6 * m.sequenceShare;
    case 'cards3': return 0.4 + (n >= 5 || n === 3 ? 0.25 : -0.05) + (m.avgSectionWords <= 30 ? 0.15 : -0.15);
    case 'split': return 0.35 + 0.6 * m.contrastShare + (n % 2 === 0 ? 0.1 : -0.1);
    default: return 0.5;
  }
}

export function generateLayouts({ content_metrics, sections, facts, illustrations = [], style_spec }) {
  const m = content_metrics;
  return TEMPLATES.map((template) => {
    const { regions, textW, hasIl } = headerRegions(m, illustrations);
    const y0 = placeHeader(regions, textW, hasIl, style_spec?.title || m.title, style_spec?.subtitle);
    const body = layoutBody(template, sections, facts, y0);
    regions.push(...body.regions);
    let bottom = body.bottom;
    const extra = illustrations.slice(1);
    if (extra.length) {
      const w = Math.min(220, (CANVAS_W - 2 * M - (extra.length - 1) * GAP) / extra.length);
      const total = extra.length * w + (extra.length - 1) * GAP;
      extra.forEach((il, i) => regions.push({ role: 'illustration', ref: il.id, x: (CANVAS_W - total) / 2 + i * (w + GAP), y: bottom, w, h: w * 0.75 }));
      bottom += w * 0.75 + GAP;
    }
    const height = Math.round(bottom + M - GAP);
    // Balance: wasted area inside equal-height rows lowers the score; very tall canvases too.
    const secs = regions.filter((r) => r.role === 'section');
    const fill = secs.reduce((s, r) => s + sectionHeight(sections.find((x) => x.id === r.ref), factsOf(facts, r.ref), r.w) * r.w, 0) / Math.max(1, secs.reduce((s, r) => s + r.h * r.w, 0));
    const aspect = height / CANVAS_W;
    const aspectPenalty = aspect > 3 ? 0.15 : aspect > 2.2 ? 0.07 : 0;
    const score = Math.max(0, Math.min(1, templateFit(template, m) * (0.6 + 0.4 * fill) - aspectPenalty));
    return { id: template, name: TEMPLATE_NAMES[template], width: CANVAS_W, height, regions, score: Math.round(score * 100) / 100, aspect: Math.round(aspect * 100) / 100 };
  }).sort((a, b) => b.score - a.score);
}

// ---------- P6 [tool_3 compose] -> r16 canvas (visual, as an element list) ----------
let _uid = 0;
const uid = (p) => `${p}${++_uid}`;

export function composeCanvas({ layout, sections, facts, keywords = [], icons = [], illustrations = [], style_spec }) {
  _uid = 0;
  const p = style_spec.palette;
  const font = style_spec.font || 'sans-serif';
  const els = [{ id: 'bg', kind: 'rect', x: 0, y: 0, w: layout.width, h: layout.height, fill: p.background, rx: 0, locked: true }];
  const kwOf = Object.fromEntries(keywords.map((k) => [k.factId, k.keyword]));
  const iconOf = Object.fromEntries(icons.map((i) => [i.factId, i.svg]));
  const ilOf = Object.fromEntries(illustrations.map((i) => [i.id, i.svg]));
  for (const r of layout.regions) {
    if (r.role === 'title') els.push({ id: 'title', kind: 'text', x: r.x, y: r.y, w: r.w, text: style_spec.title, size: 34, lh: 40, weight: 800, fill: p.primary });
    else if (r.role === 'subtitle') els.push({ id: 'subtitle', kind: 'text', x: r.x, y: r.y, w: r.w, text: style_spec.subtitle || '', size: 16, lh: 22, weight: 400, fill: p.text });
    else if (r.role === 'illustration' && ilOf[r.ref]) els.push({ id: uid('il'), kind: 'svg', ref: r.ref, x: r.x, y: r.y, w: r.w, h: r.h, svg: ilOf[r.ref], color: p.primary });
    else if (r.role === 'connector' || r.role === 'divider') els.push({ id: uid('line'), kind: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, fill: p.secondary, rx: r.w / 2, opacity: 0.5 });
    else if (r.role === 'marker') els.push({ id: uid('mk'), kind: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, fill: p.accent, rx: r.w / 2 });
    else if (r.role === 'section') {
      const s = sections.find((x) => x.id === r.ref);
      if (!s) continue;
      els.push({ id: `card_${s.id}`, kind: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, fill: p.secondary, rx: 10, opacity: 0.12 });
      els.push({ id: `bar_${s.id}`, kind: 'rect', x: r.x, y: r.y, w: 5, h: r.h, fill: p.primary, rx: 2 });
      let y = r.y + PAD;
      const hLines = wrapText(s.heading, r.w - 2 * PAD, T.heading.size).length;
      els.push({ id: `head_${s.id}`, kind: 'text', ref: s.id, x: r.x + PAD, y, w: r.w - 2 * PAD, text: s.heading, size: T.heading.size, lh: T.heading.lh, weight: 700, fill: p.primary });
      y += hLines * T.heading.lh + 6;
      const bLines = wrapText(s.text, r.w - 2 * PAD, T.body.size).length;
      els.push({ id: `body_${s.id}`, kind: 'text', ref: s.id, x: r.x + PAD, y, w: r.w - 2 * PAD, text: s.text, size: T.body.size, lh: T.body.lh, weight: 400, fill: p.text });
      y += bLines * T.body.lh + 10;
      for (const f of factsOf(facts, s.id)) {
        const fh = factBlockHeight(f, r.w);
        if (iconOf[f.id]) els.push({ id: `icon_${f.id}`, kind: 'svg', ref: f.id, x: r.x + PAD, y, w: T.icon, h: T.icon, svg: iconOf[f.id], color: p.accent });
        els.push({ id: `fact_${f.id}`, kind: 'text', ref: f.id, x: r.x + PAD + T.icon + 10, y, w: r.w - 2 * PAD - T.icon - 10, text: f.text, size: T.fact.size, lh: T.fact.lh, weight: 500, fill: p.text, highlight: kwOf[f.id] || '', highlightFill: p.primary });
        y += fh;
      }
    }
  }
  return { width: layout.width, height: layout.height, font, fontFamily: FONT_STACKS[font] || FONT_STACKS['sans-serif'], layoutId: layout.id, elements: els };
}

// ---------- rendering + P6 [tool_3 translate] -> r17 svg_code (formal) ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svgParts(svg) {
  const vb = (svg.match(/viewBox\s*=\s*"([^"]+)"/) || [])[1] || '0 0 24 24';
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return { vb, inner };
}

function renderText(el) {
  const lines = wrapText(el.text, el.w, el.size);
  const hl = el.highlight ? el.text.toLowerCase().indexOf(el.highlight.toLowerCase()) : -1;
  const hs = hl, he = hl >= 0 ? hl + el.highlight.length : -1;
  const tspans = lines.map((ln, i) => {
    const dy = i === 0 ? el.size : el.lh;
    let content;
    if (hs >= 0 && hs < ln.start + ln.text.length && he > ln.start) {
      const a = Math.max(0, hs - ln.start), b = Math.min(ln.text.length, he - ln.start);
      content = `${esc(ln.text.slice(0, a))}<tspan font-weight="800" fill="${el.highlightFill}">${esc(ln.text.slice(a, b))}</tspan>${esc(ln.text.slice(b))}`;
    } else content = esc(ln.text);
    return `<tspan x="${r(el.x)}" dy="${dy}">${content}</tspan>`;
  }).join('');
  return `<text y="${r(el.y)}" font-size="${el.size}" font-weight="${el.weight}" fill="${el.fill}">${tspans}</text>`;
}
const r = (n) => Math.round(n * 10) / 10;

export function renderElement(el, interactive = false) {
  const data = interactive ? ` data-id="${esc(el.id)}" class="el${el.locked ? ' locked' : ''}"` : '';
  let body;
  if (el.kind === 'rect') body = `<rect x="${r(el.x)}" y="${r(el.y)}" width="${r(el.w)}" height="${r(el.h)}" rx="${el.rx || 0}" fill="${el.fill}"${el.opacity != null ? ` fill-opacity="${el.opacity}"` : ''}/>`;
  else if (el.kind === 'text') body = renderText(el);
  else if (el.kind === 'svg') {
    const { vb, inner } = svgParts(el.svg);
    body = `<svg x="${r(el.x)}" y="${r(el.y)}" width="${r(el.w)}" height="${r(el.h)}" viewBox="${esc(vb)}" preserveAspectRatio="xMidYMid meet" color="${el.color}" style="color:${el.color}">${inner}</svg>`;
  } else body = '';
  return interactive ? `<g${data}>${body}</g>` : body;
}

export function renderCanvas(canvas, interactive = false) {
  const body = canvas.elements.map((el) => renderElement(el, interactive)).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" font-family="${esc(canvas.fontFamily)}">\n  ${body}\n</svg>`;
}

/** [tool_3 translate]: r16 canvas -> r17 standalone SVG source. */
export function canvasToSvg(canvas) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${renderCanvas(canvas, false)}\n`;
}

/** Thumbnail wireframe for a layout candidate (r14 item). */
export function layoutThumbnail(layout) {
  const fill = { title: '#334', subtitle: '#99a', illustration: '#f2c46d', section: '#9fb8d6', connector: '#667', divider: '#667', marker: '#e07a5f' };
  const rects = layout.regions.map((g) => `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${Math.max(g.h, 6)}" rx="${g.role === 'section' ? 8 : 2}" fill="${fill[g.role] || '#ccc'}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" preserveAspectRatio="xMidYMin meet"><rect width="${layout.width}" height="${layout.height}" fill="#fff"/>${rects}</svg>`;
}
