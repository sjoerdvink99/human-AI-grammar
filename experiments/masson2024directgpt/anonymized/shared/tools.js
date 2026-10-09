// Deterministic [tool …] steps of the design. Shared by the browser and the server (plain ES module).

// ---------------------------------------------------------------- Write mode (processes 1–5)

/** Process 2 [tool compose]: r2 + r3 + r4 -> r5 (prompt for rewriting one span). */
export function composeSpanPrompt(r2, r3, r4) {
  const before = r2.slice(Math.max(0, r3.start - 600), r3.start);
  const after = r2.slice(r3.end, r3.end + 600);
  return [
    'You are rewriting one passage inside a larger document.',
    '',
    '<document>',
    r2,
    '</document>',
    '',
    '<context_before>' + before + '</context_before>',
    '<selected_passage>' + r3.text + '</selected_passage>',
    '<context_after>' + after + '</context_after>',
    '',
    '<instruction>' + r4 + '</instruction>',
    '',
    'Rewrite ONLY the selected passage according to the instruction so that it still fits seamlessly between the context before and after it.',
    'Reply with the replacement passage only: no quotes, no explanation, no surrounding context.',
  ].join('\n');
}

/** Process 2 [tool compose]: r2_1 + r6 (at r3) -> r2_2. */
export function spliceSpan(r2, r3, r6) {
  if (r2.slice(r3.start, r3.end) !== r3.text) throw new Error('Selection no longer matches the document');
  return r2.slice(0, r3.start) + r6 + r2.slice(r3.end);
}

/** Process 3 [tool compose]: r2 + r7 + r8* -> r9. */
export function composeMultiSpanPrompt(r2, r7, r8) {
  const spans = r8
    .map((s, i) => `<passage n="${i + 1}" chars="${s.start}-${s.end}">${s.text}</passage>`)
    .join('\n');
  return [
    'You are editing a document. The user selected several passages that the edit should focus on.',
    '',
    '<document>',
    r2,
    '</document>',
    '',
    '<selected_passages>',
    spans,
    '</selected_passages>',
    '',
    '<instruction>' + r7 + '</instruction>',
    '',
    'Apply the instruction, concentrating your changes on the selected passages (and on whatever must change elsewhere to stay consistent with them). Keep everything else as it is.',
    'Reply with the complete revised document only, with no commentary.',
  ].join('\n');
}

/** Process 5 [tool modify] #1: r2_4 -> r2_5. Normalise whitespace and typography. */
export function cleanupText(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/([^\n]) {2,}/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(^|[\s(\[{])"(?=\S)/g, '$1“')
    .replace(/"/g, '”')
    .replace(/(^|[\s(\[{])'(?=\S)/g, '$1‘')
    .replace(/'/g, '’')
    .replace(/\s--\s/g, ' — ')
    .replace(/\.\.\./g, '…')
    .trim() + '\n';
}

/** Process 5 [tool modify] #2: r2_5 -> r2_6. Number Markdown headings hierarchically (1, 1.1, …). */
export function numberHeadings(text) {
  const counters = [];
  let minLevel = Infinity;
  for (const m of text.matchAll(/^(#{1,6})\s/gm)) minLevel = Math.min(minLevel, m[1].length);
  // Do not number the single top-level title, if there is exactly one.
  const tops = [...text.matchAll(/^(#{1,6})\s/gm)].filter((m) => m[1].length === minLevel).length;
  const base = tops === 1 ? minLevel + 1 : minLevel;
  return text.replace(/^(#{1,6})\s+(?:\d+(?:\.\d+)*\.?\s+)?(.*)$/gm, (line, hashes, title) => {
    const level = hashes.length;
    if (level < base) return `${hashes} ${title}`;
    const d = level - base;
    counters.length = d + 1;
    for (let i = 0; i < d; i++) counters[i] = counters[i] || 1;
    counters[d] = (counters[d] || 0) + 1;
    return `${hashes} ${counters.join('.')} ${title}`;
  });
}

/** Strip code fences / preamble a model may wrap text in (validation of ~ outputs). */
export function cleanModelText(s) {
  let t = String(s).trim();
  const fence = t.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
  if (fence) t = fence[1];
  return t;
}

// ---------------------------------------------------------------- Draw mode (processes 6–9)

const SHAPE_TAGS = 'rect|circle|ellipse|line|polyline|polygon|path|text|g|image|use|tspan';

/** Process 6 [tool modify]: r12_1 -> r12_2. Extract, sanitise and normalise SVG code. */
export function sanitizeSvg(raw) {
  const m = String(raw).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Model output contained no <svg> element');
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/javascript:/gi, '');

  // Root attributes: namespace and viewBox.
  svg = svg.replace(/<svg\b([^>]*)>/i, (tag, attrs) => {
    let a = attrs;
    if (!/\sxmlns=/.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    if (!/\sviewBox=/.test(a)) {
      const w = parseFloat((a.match(/\swidth="([\d.]+)/) || [])[1]) || 800;
      const h = parseFloat((a.match(/\sheight="([\d.]+)/) || [])[1]) || 600;
      a += ` viewBox="0 0 ${w} ${h}"`;
    }
    a = a.replace(/\s(width|height)="[^"]*"/g, '');
    return `<svg${a}>`;
  });

  // Give every shape a stable id so regions can be mapped to elements and the model can refer to them.
  const used = new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]));
  let n = 1;
  const re = new RegExp(`<(${SHAPE_TAGS})\\b([^>]*?)(/?)>`, 'g');
  svg = svg.replace(re, (tag, name, attrs, selfClose) => {
    if (/\sid=/.test(attrs)) return tag;
    let id;
    do id = `e${n++}`;
    while (used.has(id));
    used.add(id);
    return `<${name} id="${id}"${attrs}${selfClose}>`;
  });
  return svg;
}

export function viewBoxOf(svg) {
  const m = svg.match(/viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)\s*"/);
  return m ? m.slice(1).map(Number) : [0, 0, 800, 600];
}

/**
 * Processes 7, 8, 9 [tool compose]: r12 + regions* + instruction -> composed prompt (r16 / r19 / r21).
 * regions: [{x, y, w, h, elements: [{id, tag}]}] in SVG user coordinates.
 */
export function composeRegionPrompt(r12, regions, instruction) {
  const vb = viewBoxOf(r12);
  const lines = regions.map((r, i) => {
    const els = r.elements && r.elements.length ? r.elements.map((e) => `${e.tag}#${e.id}`).join(', ') : 'none (empty area)';
    return `Region ${i + 1}: x=${Math.round(r.x)} y=${Math.round(r.y)} width=${Math.round(r.w)} height=${Math.round(r.h)}; elements overlapping it: ${els}`;
  });
  return [
    'You are editing an SVG drawing. The user marked rectangular regions on the rendered image.',
    `The SVG viewBox is ${vb.join(' ')}; region coordinates use the same coordinate system.`,
    '',
    '<svg_code>',
    r12,
    '</svg_code>',
    '',
    '<marked_regions>',
    ...lines,
    '</marked_regions>',
    '',
    '<instruction>' + instruction + '</instruction>',
    '',
    'Apply the instruction to the content inside the marked regions (add new content inside them if a region is empty). Leave the rest of the drawing unchanged and keep existing element ids.',
    'Reply with the complete updated SVG code only, starting with <svg and ending with </svg>.',
  ].join('\n');
}

/** Process 9 [tool translate]: r17 -> r20. Turn the previous instruction into a reusable one for new regions. */
export function translateRepeatInstruction(r17) {
  return `Make the same kind of change as the previous edit, now in the newly marked regions. Previous instruction: "${r17.trim()}"`;
}
