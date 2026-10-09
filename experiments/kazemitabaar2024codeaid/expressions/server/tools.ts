// Deterministic tool steps (tool_1, tool_2). Pure functions, unit-tested in tools.test.ts.
import { randomUUID } from 'node:crypto';
import type { ChangeLabel, LineExplanation, Thread, ThreadTurn, Version } from '../shared/types.ts';

// ---------- tool_1 compose: thread records ----------

export function composeThread(system: Version, question: string, answer: string): Thread {
  return { id: randomUUID(), version: 1, system, turns: [{ question, answer, kind: 'initial' }] };
}

/** Appends a turn. Free follow-ups (process 12/23) loop back to the same version; suggested follow-ups (process 13) bump it. */
export function appendTurn(thread: Thread, turn: ThreadTurn, bumpVersion: boolean): Thread {
  return { ...thread, version: bumpVersion ? thread.version + 1 : thread.version, turns: [...thread.turns, turn] };
}

export function threadAsText(thread: Thread): string {
  return thread.turns.map((t, i) => `Q${i + 1}: ${t.question}\nA${i + 1}: ${t.answer}`).join('\n\n');
}

// ---------- tool_1 extract: annotated text → lines + explanation records ----------

export const EXPLAIN_MARKER = '#>';

/**
 * Splits annotated pseudocode (each line optionally ends in "#> explanation")
 * into the clean pseudocode and one explanation record per line.
 */
export function extractAnnotated(annotated: string): { text: string; explanations: LineExplanation[] } {
  const lines = stripFences(annotated).replace(/\r\n/g, '\n').split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  while (lines.length && !lines[0].trim()) lines.shift();
  const explanations = lines.map((raw, line) => {
    const idx = raw.indexOf(EXPLAIN_MARKER);
    if (idx < 0) return { line, text: raw.replace(/\s+$/, ''), explanation: '' };
    return { line, text: raw.slice(0, idx).replace(/\s+$/, ''), explanation: raw.slice(idx + EXPLAIN_MARKER.length).trim() };
  });
  return { text: explanations.map((e) => e.text).join('\n'), explanations };
}

/**
 * Extracts per-line explanations from a numbered listing ("  12 | code   //#> explanation").
 * Lines are keyed by their number so the original code text is preserved even if the model altered it.
 */
export function extractNumberedExplanations(originalCode: string, listing: string): LineExplanation[] {
  const original = originalCode.split('\n');
  const byLine = new Map<number, string>();
  for (const raw of stripFences(listing).split('\n')) {
    const m = raw.match(/^\s*(\d+)\s*\|(.*)$/);
    if (!m) continue;
    const idx = m[2].indexOf('//' + EXPLAIN_MARKER);
    if (idx < 0) continue;
    const n = Number(m[1]) - 1;
    const text = m[2].slice(idx + 2 + EXPLAIN_MARKER.length).trim();
    if (n >= 0 && n < original.length && text) byLine.set(n, text);
  }
  return original.map((text, line) => ({ line, text, explanation: byLine.get(line) ?? '' }));
}

export function numberLines(code: string, suffix?: (i: number) => string): string {
  const lines = code.split('\n');
  const w = String(lines.length).length;
  return lines.map((l, i) => `${String(i + 1).padStart(w)} | ${l}${suffix ? suffix(i) : ''}`).join('\n');
}

function stripFences(text: string): string {
  const m = text.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  return m ? m[1] : text;
}

// ---------- tool_1 modify: buggy_code_v2_1 → buggy_code_v2_2 ----------

/** Normalizes line endings, tabs and trailing whitespace so line matching is stable. */
export function normalizeCode(code: string): string {
  const lines = code.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.join('\n');
}

// ---------- tool_2 match: line alignment between buggy and hidden fixed code ----------

export interface LineMatch {
  buggyLine: number | null;
  fixedLine: number | null;
}

export function diffLines(buggy: string, fixed: string): LineMatch[] {
  const a = buggy.split('\n').map((l) => l.trim());
  const b = fixed.split('\n').map((l) => l.trim());
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: LineMatch[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) out.push({ buggyLine: i++, fixedLine: j++ });
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ buggyLine: i++, fixedLine: null });
    else out.push({ buggyLine: null, fixedLine: j++ });
  }
  while (i < n) out.push({ buggyLine: i++, fixedLine: null });
  while (j < m) out.push({ buggyLine: null, fixedLine: j++ });
  return out;
}

// ---------- tool_1 assign: matches → one change label per buggy line ----------

export function assignLabels(buggy: string, fixed: string, matches: LineMatch[]): ChangeLabel[] {
  const buggyLines = buggy.split('\n');
  const fixedLines = fixed.split('\n');
  const labels: ChangeLabel[] = buggyLines.map(() => 'unchanged');
  let lastMatched = -1;
  let k = 0;
  while (k < matches.length) {
    if (matches[k].buggyLine !== null && matches[k].fixedLine !== null) {
      lastMatched = matches[k].buggyLine!;
      k++;
      continue;
    }
    const deleted: number[] = [];
    let inserted = 0;
    while (k < matches.length && (matches[k].buggyLine === null || matches[k].fixedLine === null)) {
      const mm = matches[k];
      if (mm.buggyLine !== null) {
        if (buggyLines[mm.buggyLine].trim()) deleted.push(mm.buggyLine);
      } else if (fixedLines[mm.fixedLine!].trim()) inserted++;
      k++;
    }
    deleted.forEach((d, idx) => (labels[d] = idx < inserted ? 'modified' : 'removed'));
    if (deleted.length === 0 && inserted > 0) {
      const anchor = Math.max(lastMatched, 0);
      if (labels[anchor] === 'unchanged') labels[anchor] = 'missing_after';
    }
    if (deleted.length) lastMatched = deleted[deleted.length - 1];
  }
  return labels;
}

const LABEL_TEXT: Record<ChangeLabel, string> = {
  unchanged: '',
  modified: '//@modified (this line needs to change)',
  removed: '//@removed (this line should not be here)',
  missing_after: '//@missing_after (something is missing right after this line)',
};

/** annotated_buggy_code_v2_1: numbered buggy code with a label marker on each changed line. */
export function annotateBuggyCode(buggy: string, labels: ChangeLabel[]): string {
  return numberLines(buggy, (i) => (labels[i] && labels[i] !== 'unchanged' ? `    ${LABEL_TEXT[labels[i]]}` : ''));
}

// ---------- v1 tool_1 extract: [[keyword]] markup → answer + keywords ----------

export function extractKeywords(marked: string): { answer: string; keywords: string[] } {
  const keywords: string[] = [];
  const answer = marked.replace(/\[\[([^\]\n]{1,60})\]\]/g, (_, k: string) => {
    const kw = k.trim();
    if (!keywords.some((x) => x.toLowerCase() === kw.toLowerCase())) keywords.push(kw);
    return kw;
  });
  return { answer, keywords };
}

// ---------- v1 tool_1 select: keep the suggestions, drop the hidden fixed code ----------

export function selectSuggestions(hiddenFixedCode: string, suggestions: string[]): string[] {
  const codeLines = new Set(
    hiddenFixedCode.split('\n').map((l) => l.trim()).filter((l) => l.length > 12),
  );
  return suggestions
    .map((s) => s.replace(/```[\s\S]*?```/g, '').trim())
    .filter((s) => s.length > 0)
    .filter((s) => ![...codeLines].some((line) => s.includes(line)));
}
