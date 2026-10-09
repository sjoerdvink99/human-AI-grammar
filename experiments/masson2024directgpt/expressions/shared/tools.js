// Deterministic [tool …] steps from design.json. Pure functions, used by the server
// (prompt composition, output validation) and by the browser (splicing, tidy, commands).

// ---------- helpers for generative-output validation ----------

/** Remove a surrounding Markdown code fence that models sometimes add. */
export function stripFences(s) {
  const t = String(s ?? '').trim();
  const m = t.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n?```$/);
  return m ? m[1] : t;
}

/** Extract the single <svg>…</svg> element from model output, or throw. */
export function extractSvg(s) {
  const m = String(s ?? '').match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Model output did not contain an <svg> element');
  return m[0];
}

// ---------- Process 2: local edit ----------

export const SPAN_OPEN = '⟦';
export const SPAN_CLOSE = '⟧';

/** P2 [tool compose]: text_1 + span_1 + local_instruction_1 -> localized_prompt_1 */
export function composeLocalizedPrompt(text, span, localInstruction) {
  checkSpan(text, span);
  const marked = text.slice(0, span.start) + SPAN_OPEN + text.slice(span.start, span.end) + SPAN_CLOSE + text.slice(span.end);
  return [
    'DOCUMENT (the span to rewrite is marked with ' + SPAN_OPEN + ' and ' + SPAN_CLOSE + '):',
    '"""',
    marked,
    '"""',
    '',
    'SELECTED SPAN:',
    '"""',
    span.text,
    '"""',
    '',
    'INSTRUCTION FOR THE SELECTED SPAN: ' + localInstruction.trim(),
    '',
    'Return only the replacement text for the selected span. It must fit seamlessly into the surrounding document. Do not repeat text outside the span, do not include the markers, and do not add commentary.',
  ].join('\n');
}

/** P2 [tool compose]: text_1 + replacement_1 -> text_2 */
export function spliceReplacement(text, span, replacement) {
  checkSpan(text, span);
  return text.slice(0, span.start) + replacement + text.slice(span.end);
}

function checkSpan(text, span) {
  if (!span || !(span.start >= 0) || !(span.end > span.start) || span.end > text.length) {
    throw new Error('Invalid span');
  }
  if (text.slice(span.start, span.end) !== span.text) throw new Error('Span no longer matches the text');
}

// ---------- Process 3: referential edit ----------

/** P3 [tool compose]: text_2 + reference_instruction_1 + referents_1* -> referential_prompt_1 */
export function composeReferentialPrompt(text, referenceInstruction, referents) {
  if (!referents?.length) throw new Error('Select at least one referent');
  referents.forEach((r) => checkSpan(text, r));
  const list = referents
    .map((r, i) => `@${i + 1} (characters ${r.start}–${r.end}): """${r.text}"""`)
    .join('\n');
  return [
    'DOCUMENT:',
    '"""',
    text,
    '"""',
    '',
    'REFERENCED PASSAGES (the instruction refers to them as @1, @2, …):',
    list,
    '',
    'INSTRUCTION: ' + referenceInstruction.trim(),
    '',
    'Apply the instruction to the document, using the referenced passages as the instruction says. Return the complete revised document only, with no commentary.',
  ].join('\n');
}

// ---------- Process 4: global edit ----------

export function composeGlobalPrompt(text, globalInstruction) {
  return [
    'DOCUMENT:',
    '"""',
    text,
    '"""',
    '',
    'INSTRUCTION FOR THE WHOLE DOCUMENT: ' + globalInstruction.trim(),
    '',
    'Return the complete revised document only, with no commentary.',
  ].join('\n');
}

// ---------- Process 5: tidy (two tool modify steps) ----------

/** P5 [tool modify] text_4 -> text_5: normalize whitespace and line endings. */
export function normalizeWhitespace(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/([^\s])[ \t]{2,}/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}

/** P5 [tool modify] text_5 -> text_6: typographic quotes, dashes and ellipses. */
export function smartTypography(text) {
  return text
    .replace(/\.\.\./g, '…')
    .replace(/ -- /g, ' — ')
    .replace(/(\d)-(\d)/g, '$1–$2')
    .replace(/(^|[\s([{—–-])"/g, '$1“')
    .replace(/"/g, '”')
    .replace(/(^|[\s([{—–-])'/g, '$1‘')
    .replace(/'/g, '’');
}

// ---------- Process 6–9: drawing ----------

const SVG_RULES =
  'Every drawable element should carry a short, meaningful id attribute. Keep existing data-shape-id attributes unchanged on shapes you keep. Do not use <script>, <foreignObject>, event handler attributes, external images or fonts.';

export function composeImagePrompt(imageInstruction) {
  return [
    'Draw this picture as a single standalone SVG: ' + imageInstruction.trim(),
    '',
    'Use viewBox="0 0 800 600". ' + SVG_RULES,
    'Return only the SVG markup, starting with <svg and ending with </svg>.',
  ].join('\n');
}

/** P7 [tool compose]: svg_2 + shapes_1* + image_edit_instruction_1 -> image_edit_prompt_1 */
export function composeImageEditPrompt(svg, shapes, imageEditInstruction) {
  if (!shapes?.length) throw new Error('Select at least one shape');
  const list = shapes
    .map((s) => `- data-shape-id="${s.id}" <${s.tag}> at x=${r(s.bbox.x)} y=${r(s.bbox.y)} width=${r(s.bbox.width)} height=${r(s.bbox.height)}`)
    .join('\n');
  return [
    'CURRENT SVG:',
    svg,
    '',
    'SELECTED SHAPES:',
    list,
    '',
    'INSTRUCTION FOR THE SELECTED SHAPES: ' + imageEditInstruction.trim(),
    '',
    'Change only the selected shapes as instructed (you may add elements if the instruction requires it); leave all other elements exactly as they are. ' + SVG_RULES,
    'Return the complete updated SVG only, starting with <svg and ending with </svg>.',
  ].join('\n');
}

/**
 * P8 [tool compose]: svg_3 + draw_instruction_1 + locations_1* -> svg_prompt_1
 * P9 [tool compose]: svg_4 + command_1 + locations_2* -> reused_prompt_1
 */
export function composeDrawPrompt(svg, instruction, locations) {
  if (!locations?.length) throw new Error('Click at least one location on the drawing');
  const list = locations.map((p, i) => `${i + 1}. (x=${r(p.x)}, y=${r(p.y)})`).join('\n');
  return [
    'CURRENT SVG:',
    svg,
    '',
    'WHAT TO DRAW: ' + instruction.trim(),
    '',
    'LOCATIONS (SVG user coordinates; draw one instance centred on each):',
    list,
    '',
    'Add the new elements at those locations, sized to fit the existing picture; leave all existing elements exactly as they are. ' + SVG_RULES,
    'Return the complete updated SVG only, starting with <svg and ending with </svg>.',
  ].join('\n');
}

/** P9 [tool translate]: draw_instruction_1 -> command_1 (a reusable, named command). */
export function toCommand(drawInstruction) {
  const text = drawInstruction.trim().replace(/\s+/g, ' ');
  if (!text) throw new Error('Empty draw instruction');
  const words = text.replace(/^(please\s+)?(draw|add|place|put)\s+(an?\s+|the\s+|some\s+)?/i, '').split(' ');
  const label = words.slice(0, 3).join(' ') + (words.length > 3 ? '…' : '');
  return { label, text };
}

const r = (n) => Math.round(Number(n) * 10) / 10;
