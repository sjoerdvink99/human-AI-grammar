// tool_2: static code analyzer — matches original and corrected lines (LCS line alignment).
// tool_1 assign: labels additions, removals and modifications on the buggy code.

const norm = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * tool_2 match: align lines of `a` (buggy) and `b` (fixed).
 * @returns {Array<{type:'match'|'del'|'add', a?:number, b?:number}>} 0-based indices
 */
export function matchLines(aText, bText) {
  const a = aText.split('\n').map(norm);
  const b = bText.split('\n').map(norm);
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ type: 'match', a: i++, b: j++ }); }
    else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push({ type: 'del', a: i++ });
    else ops.push({ type: 'add', b: j++ });
  }
  while (i < n) ops.push({ type: 'del', a: i++ });
  while (j < m) ops.push({ type: 'add', b: j++ });
  return ops;
}

export const MARK_RE = /\/\*#(\d+) (ADDED|REMOVED|MODIFIED)(?::\s*([\s\S]*?))?\s*\*\//g;

/**
 * tool_1 assign: group unmatched lines into hunks and label them.
 * Blank-line-only differences are ignored.
 * @returns {{ annotated: string, labels: Array<{id:number, kind:'added'|'removed'|'modified', lines:number[], insertAfter:number|null}> }}
 *   lines are 1-based buggy line numbers; insertAfter is the 1-based line after which code is missing (0 = top).
 */
export function assignChangeLabels(buggyText, fixedText, ops) {
  const buggy = buggyText.split('\n');
  const fixed = fixedText.split('\n');
  const labels = [];
  let hunk = null;
  let lastA = -1;
  const flush = () => {
    if (!hunk) return;
    const dels = hunk.dels.filter((i) => norm(buggy[i]) !== '');
    const adds = hunk.adds.filter((j) => norm(fixed[j]) !== '');
    // Pair removed and added lines one-to-one as modifications; leftovers are removals or one insertion point.
    const pairs = Math.min(dels.length, adds.length);
    for (let k = 0; k < pairs; k++) labels.push({ id: labels.length + 1, kind: 'modified', lines: [dels[k] + 1], insertAfter: null });
    for (const d of dels.slice(pairs)) labels.push({ id: labels.length + 1, kind: 'removed', lines: [d + 1], insertAfter: null });
    if (adds.length > pairs) {
      const after = dels.length ? dels[dels.length - 1] + 1 : hunk.after + 1;
      labels.push({ id: labels.length + 1, kind: 'added', lines: [], insertAfter: after });
    }
    hunk = null;
  };
  for (const op of ops) {
    if (op.type === 'match') { flush(); lastA = op.a; continue; }
    if (!hunk) hunk = { dels: [], adds: [], after: lastA };
    if (op.type === 'del') { hunk.dels.push(op.a); lastA = op.a; }
    else hunk.adds.push(op.b);
  }
  flush();

  // annotated_buggy_code_v2_1: buggy code with /*#n KIND*/ markers.
  const out = [];
  const byLine = new Map();
  for (const l of labels) if (l.lines.length) byLine.set(l.lines[0], l); // one marker per hunk, on its first line
  const inserts = new Map();
  for (const l of labels) if (l.kind === 'added') inserts.set(l.insertAfter, [...(inserts.get(l.insertAfter) || []), l]);
  const pushInserts = (k) => (inserts.get(k) || []).forEach((l) => out.push(`/*#${l.id} ADDED*/`));
  pushInserts(0);
  buggy.forEach((line, i) => {
    const l = byLine.get(i + 1);
    out.push(l ? `${line} /*#${l.id} ${l.kind.toUpperCase()}*/` : line);
    pushInserts(i + 1);
  });
  return { annotated: out.join('\n'), labels };
}
