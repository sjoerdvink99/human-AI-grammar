// Deterministic "tool" steps of System X. Pure functions, shared by the
// browser and the Node tests. Names follow design.json identifiers.

// ---------------------------------------------------------------------------
// History — tool modify (process 5: undo / redo on saved states)
// ---------------------------------------------------------------------------
export class History {
  constructor() {
    this.entries = []; // {value, label}
    this.index = -1;
  }
  get current() {
    return this.index >= 0 ? this.entries[this.index].value : '';
  }
  get currentLabel() {
    return this.index >= 0 ? this.entries[this.index].label : '';
  }
  push(value, label) {
    if (this.index >= 0 && this.entries[this.index].value === value) return false;
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push({ value, label });
    this.index = this.entries.length - 1;
    return true;
  }
  canUndo() { return this.index > 0; }
  canRedo() { return this.index < this.entries.length - 1; }
  undo() { if (this.canUndo()) this.index--; return this.current; }
  redo() { if (this.canRedo()) this.index++; return this.current; }
  /** Drop the newest entry (used by Regenerate so the old result is replaced). */
  dropCurrent() {
    if (this.index <= 0) return this.current;
    this.entries.splice(this.index, 1);
    this.index--;
    return this.current;
  }
}

// ---------------------------------------------------------------------------
// Prompt-bar segments: [{type:'text', text}, {type:'ref', ref}]
// ---------------------------------------------------------------------------
export function segmentsHaveRefs(segments) {
  return segments.some((s) => s.type === 'ref');
}
export function segmentsToPlain(segments) {
  return segments.map((s) => (s.type === 'text' ? s.text : `[${refLabel(s.ref)}]`)).join('').trim();
}
export function refLabel(ref) {
  if (ref.kind === 'text') return ref.text.length > 24 ? ref.text.slice(0, 22) + '…' : ref.text;
  if (ref.kind === 'element') return `${ref.tag} #${ref.id}`;
  if (ref.kind === 'point') return `(${ref.x}, ${ref.y})`;
  if (ref.kind === 'slot') return `{${ref.index}}`;
  return '?';
}

// ---------------------------------------------------------------------------
// Process 1 — text generation prompt (instruction passed through as-is)
// ---------------------------------------------------------------------------
export function composeGeneratePrompt(textInstruction, kind) {
  return `Document type: ${kind === 'code' ? 'source code' : 'prose'}\n\nRequest:\n${textInstruction}`;
}

// ---------------------------------------------------------------------------
// Process 2 — localized text editing
// ---------------------------------------------------------------------------
export const SEL_OPEN = '<<<SELECTION>>>';
export const SEL_CLOSE = '<<<END SELECTION>>>';

/** tool compose: text_1 + span_1 + local_instruction_1 -> localized_prompt_1 */
export function composeLocalizedPrompt(text, span, localInstruction) {
  const marked = text.slice(0, span.start) + SEL_OPEN + text.slice(span.start, span.end) + SEL_CLOSE + text.slice(span.end);
  return [
    'Here is a document. One passage is marked between ' + SEL_OPEN + ' and ' + SEL_CLOSE + '.',
    '',
    '--- DOCUMENT ---',
    marked,
    '--- END DOCUMENT ---',
    '',
    'Selected passage:',
    span.text,
    '',
    'Instruction for the selected passage:',
    localInstruction,
    '',
    'Return ONLY the rewritten replacement for the selected passage. Do not repeat the rest of the document, do not include the markers, and do not add commentary.',
  ].join('\n');
}

/** Clean model output for a replacement passage (validation of ~ output). */
export function cleanReplacement(raw, originalSpanText) {
  let r = stripFences(raw).split(SEL_OPEN).join('').split(SEL_CLOSE).join('');
  // Preserve the selection's leading/trailing whitespace so surrounding text is unchanged.
  const lead = originalSpanText.match(/^\s*/)[0];
  const trail = originalSpanText.match(/\s*$/)[0];
  r = r.trim();
  return lead + r + trail;
}

/** tool compose: text_1 + replacement_1 -> text_2 */
export function spliceReplacement(text, span, replacement) {
  return text.slice(0, span.start) + replacement + text.slice(span.end);
}

// ---------------------------------------------------------------------------
// Process 3 — refer to text inside a prompt
// ---------------------------------------------------------------------------
export const delimOpen = (n) => `⟦R${n}⟧`;
export const delimClose = (n) => `⟦/R${n}⟧`;

export function rangesOverlap(a, b) {
  return a.start < b.end && b.start < a.end;
}

/** Number text refs in order of appearance in the prompt. */
export function numberRefs(segments) {
  let n = 0;
  return segments.map((s) => (s.type === 'ref' ? { ...s, n: ++n } : s));
}

/** tool compose: text_2 + reference_instruction_1 + referents_1* -> referential_prompt_1 */
export function composeReferentialPrompt(text, segments) {
  const numbered = numberRefs(segments);
  const refs = numbered.filter((s) => s.type === 'ref');
  // Insert delimiters from the end so earlier offsets stay valid.
  let marked = text;
  for (const s of [...refs].sort((a, b) => b.ref.start - a.ref.start)) {
    marked = marked.slice(0, s.ref.start) + delimOpen(s.n) + marked.slice(s.ref.start, s.ref.end) + delimClose(s.n) + marked.slice(s.ref.end);
  }
  const instruction = numbered.map((s) => (s.type === 'text' ? s.text : `[R${s.n}]`)).join('').trim();
  return [
    'Here is a document. Some passages are marked with numbered delimiters like ⟦R1⟧…⟦/R1⟧.',
    '',
    '--- DOCUMENT ---',
    marked,
    '--- END DOCUMENT ---',
    '',
    'Instruction (the tags [R1], [R2], … refer to the marked passages):',
    instruction,
    '',
    'Return the COMPLETE modified document with all delimiters removed. Change only what the instruction requires. No commentary.',
  ].join('\n');
}

export function stripDelimiters(text) {
  return text.replace(/⟦\/?R\d+⟧/g, '');
}

// ---------------------------------------------------------------------------
// Process 4 — global text editing
// ---------------------------------------------------------------------------
export function composeGlobalPrompt(text, globalInstruction) {
  return [
    '--- DOCUMENT ---',
    text,
    '--- END DOCUMENT ---',
    '',
    'Instruction for the whole document:',
    globalInstruction,
    '',
    'Return the COMPLETE rewritten document only. No commentary.',
  ].join('\n');
}

export function cleanDocument(raw) {
  return stripDelimiters(stripFences(raw));
}

// ---------------------------------------------------------------------------
// SVG tools — processes 6–9
// ---------------------------------------------------------------------------
export const SHAPE_TAGS = new Set([
  'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'g', 'use', 'image',
]);

/** Pull the <svg>…</svg> out of model output; throws if absent (validation). */
export function extractSvg(raw) {
  const s = stripFences(raw);
  const start = s.search(/<svg[\s>]/i);
  const end = s.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('Model output did not contain an <svg> element.');
  return s.slice(start, end + 6);
}

/** Remove scripts, event handlers, foreignObject and javascript: links. */
export function sanitizeSvg(svg) {
  return svg
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#');
}

/**
 * tool modify: svg_1 -> svg_2. Every shape element gets a unique id;
 * existing unique ids are kept so references stay stable across edits.
 * The root gets a viewBox so coordinates are well defined.
 */
export function ensureUniqueIds(svg) {
  const seen = new Set();
  // First pass: collect existing ids, to avoid generating a clash.
  const existing = new Set();
  svg.replace(/\sid\s*=\s*["']([^"']+)["']/g, (_, id) => existing.add(id));
  const counters = {};
  const fresh = (tag) => {
    let id;
    do { counters[tag] = (counters[tag] || 0) + 1; id = `${tag}-${counters[tag]}`; } while (existing.has(id) || seen.has(id));
    return id;
  };
  let out = svg.replace(/<([a-zA-Z][\w:-]*)(\s[^<>]*?)?(\/?)>/g, (m, tag, attrs = '', slash) => {
    const t = tag.toLowerCase();
    if (t === 'svg') {
      if (!/\sviewBox\s*=/.test(attrs)) {
        const w = parseFloat((attrs.match(/\swidth\s*=\s*["']([\d.]+)/) || [])[1]) || 400;
        const h = parseFloat((attrs.match(/\sheight\s*=\s*["']([\d.]+)/) || [])[1]) || 400;
        attrs = ` viewBox="0 0 ${w} ${h}"` + attrs;
      }
      return `<${tag}${attrs}${slash}>`;
    }
    if (!SHAPE_TAGS.has(t)) return m;
    const idMatch = attrs.match(/\sid\s*=\s*["']([^"']*)["']/);
    if (idMatch && idMatch[1] && !seen.has(idMatch[1])) {
      seen.add(idMatch[1]);
      return m;
    }
    const id = fresh(t);
    seen.add(id);
    const newAttrs = idMatch ? attrs.replace(idMatch[0], ` id="${id}"`) : ` id="${id}"` + attrs;
    return `<${tag}${newAttrs}${slash}>`;
  });
  if (!/xmlns\s*=/.test(out)) out = out.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return out;
}

/** svg tool modify chain: extract -> sanitize -> unique ids. */
export function prepareSvg(raw) {
  return ensureUniqueIds(sanitizeSvg(extractSvg(raw)));
}

// Process 6 prompt.
export function composeImagePrompt(imageInstruction) {
  return `Draw this as an SVG image:\n${imageInstruction}`;
}

/** Process 7 — tool compose: svg_2 + shapes_1* + image_edit_instruction_1 -> image_edit_prompt_1 */
export function composeImageEditPrompt(svg, shapeIds, instruction) {
  return [
    '--- SVG ---',
    svg,
    '--- END SVG ---',
    '',
    `Selected elements: ${shapeIds.map((id) => '#' + id).join(', ')}`,
    '',
    'Instruction (apply it ONLY to the selected elements; you may add defs such as gradients they need, but leave every other element unchanged):',
    instruction,
  ].join('\n');
}

export function describeLocation(ref) {
  if (ref.kind === 'element') return `element #${ref.id} (<${ref.tag}>)`;
  if (ref.kind === 'point') return `point (${ref.x}, ${ref.y})`;
  return '?';
}

/** Process 8/9 — tool compose: svg + instruction segments with locations -> svg_prompt */
export function composeSvgPrompt(svg, segments) {
  const instruction = segments.map((s) => (s.type === 'text' ? s.text : describeLocation(s.ref))).join('').trim();
  return [
    '--- SVG ---',
    svg,
    '--- END SVG ---',
    '',
    'Instruction (element references are SVG ids; points are in the SVG viewBox coordinate system):',
    instruction,
  ].join('\n');
}

/** Process 9 — tool translate: draw_instruction_1 -> command_1 (references become placeholders) */
export function abstractCommand(segments) {
  let n = 0;
  const template = segments.map((s) => (s.type === 'ref' ? { type: 'ref', ref: { kind: 'slot', index: ++n } } : { type: 'text', text: s.text }));
  const name = template.map((s) => (s.type === 'text' ? s.text : `‹${s.ref.index}›`)).join('').trim().replace(/\s+/g, ' ');
  return { id: hashString(JSON.stringify(template)), name, slots: n, template };
}

/** Process 9 — tool compose: command_1 + locations_2* -> segments for reused_prompt_1 */
export function fillCommand(command, locations) {
  if (locations.length !== command.slots) throw new Error(`Command needs ${command.slots} references, got ${locations.length}.`);
  return command.template.map((s) => (s.type === 'ref' ? { type: 'ref', ref: locations[s.ref.index - 1] } : s));
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
export function stripFences(raw) {
  const s = String(raw ?? '');
  const m = s.match(/^\s*```[\w-]*\s*\n([\s\S]*?)\n?```\s*$/);
  return m ? m[1] : s.replace(/^\n+|\s+$/g, '');
}

export function hashString(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return 'c' + (h >>> 0).toString(36);
}
