// tool_1 modify: code preprocessing (buggy_code_v2_1 -> buggy_code_v2_2).
// Normalizes line endings, tabs, trailing whitespace and surrounding blank lines
// so that line numbers shown to the student match those the analyzer uses.
export function normalizeCode(code) {
  return String(code ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '')
    .replace(/\n{3,}/g, '\n\n');
}
