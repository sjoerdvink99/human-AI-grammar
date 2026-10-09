// process 1, step 2 — [tool_1 extract]
//   (r5_1 graph) + (r3_1 formal)* + (r4_1 language)*  ->  (r5_1 graph) + (r6_1 numeric)* + (r4_1 language)*
//
// Deterministic static analysis of each library's usage snippet (r3_1), producing a fixed
// 16-dimensional descriptor vector per library (r6_1). No model is involved.

export const CODE_FEATURES = [
  'lines',
  'statements',
  'call_depth',
  'async_await',
  'class_decl',
  'decorator',
  'import_count',
  'chained_calls',
  'keyword_args',
  'string_literals',
  'numeric_literals',
  'arrow_or_lambda',
  'jsx_or_template',
  'indexing',
  'assignment_density',
  'identifier_entropy',
];

const clamp01 = (x) => Math.max(0, Math.min(1, x));

function countMatches(text, pattern) {
  return (text.match(pattern) ?? []).length;
}

function identifierEntropy(text) {
  const identifiers = text.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  if (identifiers.length === 0) return 0;
  const counts = new Map();
  for (const id of identifiers) counts.set(id, (counts.get(id) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / identifiers.length;
    entropy -= p * Math.log2(p);
  }
  const max = Math.log2(counts.size || 1) || 1;
  return entropy / max;
}

/** Returns one { id, vector } per library, with every component in [0, 1]. */
export function extract(snippets) {
  return snippets.map(({ id, snippet }) => {
    const lines = snippet.split('\n');
    const nonEmpty = lines.filter((line) => line.trim().length > 0);
    const vector = [
      clamp01(lines.length / 10),
      clamp01(nonEmpty.length / 10),
      clamp01(countMatches(snippet, /\(/g) / 12),
      clamp01(countMatches(snippet, /\b(async|await)\b/g) / 3),
      clamp01(countMatches(snippet, /\b(class|new)\b/g) / 2),
      clamp01(countMatches(snippet, /@\w+/g) / 2),
      clamp01(countMatches(snippet, /\b(import|require|from)\b/g) / 4),
      clamp01(countMatches(snippet, /\)\s*\./g) / 4),
      clamp01(countMatches(snippet, /\w+\s*[:=]\s*[^=]/g) / 8),
      clamp01(countMatches(snippet, /['"][^'"]*['"]/g) / 6),
      clamp01(countMatches(snippet, /\b\d+(\.\d+)?\b/g) / 6),
      clamp01(countMatches(snippet, /(=>|\blambda\b)/g) / 3),
      clamp01(countMatches(snippet, /(<\/?[A-Za-z]|\{\w+\})/g) / 5),
      clamp01(countMatches(snippet, /\[[^\]]*\]/g) / 4),
      clamp01(countMatches(snippet, /(?<![=!<>])=(?!=)/g) / 5),
      clamp01(identifierEntropy(snippet)),
    ];
    return { id, vector };
  });
}
