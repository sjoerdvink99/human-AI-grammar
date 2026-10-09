// tool_1 extract / select: deterministic parsing of model outputs.
import { matchLines, MARK_RE } from './diff.js';

/** Remove fenced code blocks from prose so generated code is never displayed. */
export function stripCodeBlocks(text) {
  return String(text || '').replace(/```[\s\S]*?(```|$)/g, '_(code withheld)_').trim();
}

/** Pseudocode must not be C: reject lines that look like C statements. */
export function looksLikeC(line) {
  const s = line.trim();
  return /^#include\b/.test(s) || /;\s*$/.test(s) || /^[{}]\s*$/.test(s) ||
    /\b(int|char|float|double|void|long)\s+\**\w+\s*(\(|=|;|\[)/.test(s) || /\bprintf\s*\(|\bscanf\s*\(/.test(s);
}

/**
 * Parse annotated pseudocode: one line per row, `pseudocode ||| explanation`.
 * @returns {{pseudocode: string, explanations: Array<{line:number, explanation:string}>}}
 */
export function extractPseudocode(annotated) {
  const lines = [];
  const explanations = [];
  for (const raw of String(annotated || '').replace(/\r/g, '').split('\n')) {
    if (!raw.trim() || /^```/.test(raw.trim())) continue;
    const idx = raw.indexOf('|||');
    const text = (idx >= 0 ? raw.slice(0, idx) : raw).replace(/\s+$/, '');
    const expl = idx >= 0 ? raw.slice(idx + 3).trim() : '';
    lines.push(text);
    if (expl) explanations.push({ line: lines.length, explanation: expl });
  }
  return { pseudocode: lines.join('\n'), explanations };
}

/** Fraction of pseudocode lines that look like C. */
export function cRatio(pseudocode) {
  const ls = pseudocode.split('\n').filter((l) => l.trim());
  return ls.length ? ls.filter(looksLikeC).length / ls.length : 0;
}

const LINE_COMMENT_RE = /\/\*@\s*([\s\S]*?)\s*@\*\//;

/**
 * Parse explained code (original code + `/*@ explanation @*\/` comments) and
 * associate each explanation with the original line it follows.
 * @returns {Array<{line:number, explanation:string}>} 1-based lines of `original`
 */
export function extractLineComments(original, explained) {
  const expLines = String(explained || '').replace(/\r/g, '').split('\n').filter((l) => !/^```/.test(l.trim()));
  const codeOnly = [];
  const notes = []; // explanation attached to codeOnly index
  for (const l of expLines) {
    const m = l.match(LINE_COMMENT_RE);
    const code = l.replace(LINE_COMMENT_RE, '').replace(/\s+$/, '');
    if (m && !code.trim() && codeOnly.length) {
      // comment on its own line -> attach to previous code line
      notes[codeOnly.length - 1] = [notes[codeOnly.length - 1], m[1]].filter(Boolean).join(' ');
      continue;
    }
    codeOnly.push(code);
    if (m) notes[codeOnly.length - 1] = m[1];
  }
  const ops = matchLines(original, codeOnly.join('\n'));
  const out = [];
  for (const op of ops) if (op.type === 'match' && notes[op.b]) out.push({ line: op.a + 1, explanation: notes[op.b] });
  return out;
}

/**
 * Parse fix explanations from annotated_buggy_code_v2_2.
 * @returns {Map<number,string>} marker id -> explanation
 */
export function extractFixExplanations(annotatedV2) {
  const map = new Map();
  for (const m of String(annotatedV2 || '').matchAll(MARK_RE)) {
    if (m[3] && !map.has(Number(m[1]))) map.set(Number(m[1]), m[3].trim());
  }
  return map;
}

/** True if text reproduces a non-trivial line of the hidden code verbatim. */
export function leaksCode(text, hiddenCode) {
  const t = String(text || '').replace(/\s+/g, ' ');
  return String(hiddenCode || '').split('\n')
    .map((l) => l.replace(/\s+/g, ' ').replace(/^[\s{}]+|[\s{}]+$/g, ''))
    .filter((l) => l.length >= 18 && /[;=(]/.test(l))
    .some((l) => t.includes(l));
}

/**
 * V1 keyword markup: `[[keyword]]`.
 * @returns {{answer:string, keywords:string[], segments:Array<{text:string, keyword?:boolean}>}}
 */
export function extractKeywords(marked) {
  const segments = [];
  const keywords = [];
  let last = 0;
  const s = String(marked || '');
  for (const m of s.matchAll(/\[\[([^\]]{1,60})\]\]/g)) {
    if (m.index > last) segments.push({ text: s.slice(last, m.index) });
    segments.push({ text: m[1], keyword: true });
    if (!keywords.includes(m[1])) keywords.push(m[1]);
    last = m.index + m[0].length;
  }
  if (last < s.length) segments.push({ text: s.slice(last) });
  return { answer: segments.map((x) => x.text).join(''), keywords, segments };
}
