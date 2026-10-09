// Deterministic [tool …] steps of the design. Pure functions, unit-tested in test/tools.test.mjs.
import { DOCS } from './docs.mjs';

// ---------- tool_1 modify (P10: r41_1 -> r41_2) ----------
export function normalizeCode(code) {
  return String(code || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .split('\n').map((l) => l.replace(/\s+$/, '')).join('\n')
    .replace(/\n+$/, '');
}

// ---------- tool_1 extract: line explanations (P2 r8 -> r9 + r10*, P6 r23 -> r24 + r25*, P7 r30 -> r31 + r32*) ----------
/** Text with an overview followed by "Line N: …" / "Lines N-M: …" entries. */
export function extractLineExplanations(text) {
  const overview = [];
  const records = [];
  let current = null;
  for (const raw of String(text || '').split('\n')) {
    const m = raw.match(/^\s*(?:[-*]\s*)?\**lines?\s+(\d+)(?:\s*[-–]\s*(\d+))?\**\s*[:.)-]\s*(.*)$/i);
    if (m) {
      const from = Number(m[1]);
      const to = m[2] ? Number(m[2]) : from;
      current = { from, to, text: m[3].trim() };
      records.push(current);
    } else if (current && raw.trim()) {
      current.text += ' ' + raw.trim();
    } else if (!current && raw.trim()) {
      overview.push(raw.trim());
    }
  }
  const lines = [];
  for (const r of records) for (let n = r.from; n <= Math.min(r.to, r.from + 200); n++) lines.push({ line: n, text: r.text });
  return { overview: overview.join(' '), lines };
}

// ---------- tool_1 extract: annotated code (P8 r35 -> r38*, P10 r47_2 -> r49*, P18 r75 -> r77*) ----------
export const ANNOTATION = '#>';
/** Split code lines carrying trailing "#> explanation" into clean code + {line, text} records. */
export function extractAnnotations(annotated) {
  const code = [];
  const lines = [];
  String(annotated || '').replace(/\r\n?/g, '\n').split('\n').forEach((l, i) => {
    const idx = l.indexOf(ANNOTATION);
    if (idx >= 0) {
      code.push(l.slice(0, idx).replace(/\s+$/, ''));
      const text = l.slice(idx + ANNOTATION.length).trim();
      if (text) lines.push({ line: i + 1, text });
    } else code.push(l);
  });
  return { code: code.join('\n'), lines };
}

/**
 * Align annotations from a model-returned version of `original` back onto the original lines,
 * so a model that adds or drops lines cannot shift explanations onto the wrong line.
 */
export function alignAnnotations(original, annotated) {
  const orig = String(original).split('\n');
  const { code, lines } = extractAnnotations(annotated);
  const returned = code.split('\n');
  const byReturned = new Map(lines.map((r) => [r.line, r.text]));
  const out = [];
  let j = 0;
  for (let i = 0; i < orig.length; i++) {
    const want = orig[i].trim();
    let k = j;
    while (k < returned.length && returned[k].trim() !== want) k++;
    if (k < returned.length) {
      if (byReturned.has(k + 1)) out.push({ line: i + 1, text: byReturned.get(k + 1) });
      j = k + 1;
    }
  }
  return out;
}

// ---------- tool_1 extract: key points (P15 r61 -> r62 + r63*) ----------
export function extractKeyPoints(text) {
  const prose = [];
  const points = [];
  for (const raw of String(text || '').split('\n')) {
    const m = raw.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) points.push(m[1].trim());
    else prose.push(raw);
  }
  return { answer: prose.join('\n').replace(/\n{3,}/g, '\n\n').trim(), points };
}

// ---------- tool_1 select ----------
/** P3/P9/P11: r11 (line number) + r10* -> r12 */
export function selectLine(records, line) {
  return records.filter((r) => r.line === Number(line)).map((r) => r.text).join(' ') || null;
}
/** P5: r15 (keyword) + r14* -> r16 */
export function selectDoc(matched, name) {
  return matched.find((d) => d.name === name || d.query === name) || null;
}
/** P19: (r81 code + r82* hints) -> r82* — the fixed code is deliberately dropped. */
export function selectHintsOnly(output) {
  return { hints: output.hints.filter((h) => typeof h === 'string' && h.trim()) };
}

// ---------- tool_3 match (P4: r5* + r13 -> r14*) ----------
export function matchDocs(keywords, index = DOCS) {
  const out = [];
  const seen = new Set();
  for (const kw of keywords || []) {
    const k = String(kw).trim().replace(/\(\)?$/, '').replace(/\(.*\)$/, '').toLowerCase();
    const short = k.includes('.') ? k.split('.').pop() : k;
    const hit = index.find((d) => d.name.toLowerCase() === k || (d.aliases || []).includes(k))
      || index.find((d) => d.name.toLowerCase().split('.').pop() === short);
    if (hit && !seen.has(hit.name)) { seen.add(hit.name); out.push({ ...hit, query: kw }); }
  }
  return out;
}

// ---------- tool_2 match (P10: r41_2 + r44 -> r46*) ----------
/** LCS line diff. Returns ops: {op:'same'|'add'|'del', text}. */
export function diffLines(a, b) {
  const A = String(a).split('\n');
  const B = String(b).split('\n');
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = A[i].trimEnd() === B[j].trimEnd() ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i].trimEnd() === B[j].trimEnd()) { ops.push({ op: 'same', text: B[j] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push({ op: 'del', text: A[i++] });
    else ops.push({ op: 'add', text: B[j++] });
  }
  while (i < n) ops.push({ op: 'del', text: A[i++] });
  while (j < m) ops.push({ op: 'add', text: B[j++] });
  return ops;
}

// ---------- tool_1 assign (P10: r46* -> r47 + r48*) ----------
const LABEL = { same: 'unchanged', add: 'added', del: 'removed' };
const MARK = { same: ' ', add: '+', del: '-' };
export function assignLabels(ops) {
  return {
    merged: ops.map((o) => `${MARK[o.op]} ${o.text}`).join('\n'),
    labels: ops.map((o) => LABEL[o.op]),
  };
}

// ---------- tool_1 compose: cards (P1 r7, P15 r64) and thread appends (P12/P13/P23 loops) ----------
let counter = 0;
export function newId(prefix) { return `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`; }

export function composeCard(kind, fields) {
  return { id: newId(kind), kind, createdAt: new Date().toISOString(), thread: [], ...fields };
}
/** Returns a new version of the card with the follow-up exchange appended (r7_1 -> r7_2). */
export function appendToThread(card, question, answer) {
  return { ...card, version: (card.version || 1) + 1, thread: [...(card.thread || []), { question, answer, at: new Date().toISOString() }] };
}
/** Plain-text rendering of a card for use in a model's context. */
export function cardToContext(card) {
  const parts = [`Original question: ${card.question}`, `Answer: ${card.answer}`];
  if (card.example) parts.push(`Code example:\n${card.example}`);
  if (card.points?.length) parts.push(`Key points:\n- ${card.points.join('\n- ')}`);
  for (const t of card.thread || []) parts.push(`Follow-up question: ${t.question}\nFollow-up answer: ${t.answer}`);
  return parts.join('\n\n');
}

export function numberLines(code) {
  return String(code).split('\n').map((l, i) => `${String(i + 1).padStart(3)} | ${l}`).join('\n');
}
