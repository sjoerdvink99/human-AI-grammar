// Deterministic [tool …] steps that run in the browser (also imported by tests).

/**
 * Process 3, [tool select]: experience_statements* + rationales* -> statement + rationale + iteration_history.
 * Picks the first statement that has not been accepted or skipped yet, in generated order.
 */
export function selectNextStatement(statements) {
  return statements.findIndex((s) => s.status === 'pending');
}

/** Process 3, [tool compose]: accepted_statement -> accepted_statements* (ordered, de-duplicated). */
export function composeAcceptedStatements(accepted, statement) {
  const t = statement.trim();
  if (!t || accepted.includes(t)) return accepted;
  return [...accepted, t];
}

const tokenize = (s) => s.match(/[\p{L}\p{N}][\p{L}\p{N}'’%+.-]*[\p{L}\p{N}%+]|[\p{L}\p{N}]/gu) || [];

/** Word-level LCS diff. Returns ops: {type: 'same'|'del'|'ins', word}. */
export function wordDiff(a, b) {
  const x = tokenize(a), y = tokenize(b);
  const n = x.length, m = y.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = x[i].toLowerCase() === y[j].toLowerCase() ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i].toLowerCase() === y[j].toLowerCase()) { ops.push({ type: 'same', word: y[j] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push({ type: 'del', word: x[i++] });
    else ops.push({ type: 'ins', word: y[j++] });
  }
  while (i < n) ops.push({ type: 'del', word: x[i++] });
  while (j < m) ops.push({ type: 'ins', word: y[j++] });
  return ops;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Process 4, [tool compose]: control_profile + aligned_profile -> profile_comparison (visual).
 * Returns { stats, html } where html holds a side-by-side diff and an SVG bar chart.
 */
export function composeProfileComparison(controlProfile, alignedProfile) {
  const ops = wordDiff(controlProfile, alignedProfile);
  const kept = ops.filter((o) => o.type === 'same').length;
  const removed = ops.filter((o) => o.type === 'del').length;
  const added = ops.filter((o) => o.type === 'ins').length;
  const stats = { controlWords: kept + removed, alignedWords: kept + added, kept, removed, added };

  const left = ops.filter((o) => o.type !== 'ins')
    .map((o) => (o.type === 'del' ? `<del>${esc(o.word)}</del>` : esc(o.word))).join(' ');
  const right = ops.filter((o) => o.type !== 'del')
    .map((o) => (o.type === 'ins' ? `<ins>${esc(o.word)}</ins>` : esc(o.word))).join(' ');

  const bars = [
    { label: 'Control words', value: stats.controlWords, cls: 'bar-control' },
    { label: 'Aligned words', value: stats.alignedWords, cls: 'bar-aligned' },
    { label: 'Kept', value: kept, cls: 'bar-kept' },
    { label: 'Removed', value: removed, cls: 'bar-del' },
    { label: 'Added', value: added, cls: 'bar-ins' },
  ];
  const max = Math.max(1, ...bars.map((b) => b.value));
  const rowH = 24, labelW = 110, barW = 240;
  const svg = `<svg class="comparison-chart" viewBox="0 0 ${labelW + barW + 40} ${bars.length * rowH + 4}" role="img" aria-label="Word changes between control and aligned profile">
${bars.map((b, i) => `<g transform="translate(0 ${i * rowH})">
  <text x="${labelW - 8}" y="16" text-anchor="end">${b.label}</text>
  <rect class="${b.cls}" x="${labelW}" y="4" rx="3" width="${Math.max(2, (b.value / max) * barW)}" height="16"/>
  <text x="${labelW + Math.max(2, (b.value / max) * barW) + 6}" y="16">${b.value}</text>
</g>`).join('\n')}
</svg>`;

  const html = `<div class="diff-grid">
  <div><h4>Control profile</h4><p class="diff">${left}</p></div>
  <div><h4>Aligned profile</h4><p class="diff">${right}</p></div>
</div>
${svg}`;
  return { stats, html };
}
