// Pure helpers shared by the UI and the tests.
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const KW = 'def|class|import|from|as|return|if|elif|else|for|while|in|not|and|or|is|None|True|False|with|try|except|finally|lambda|pass|break|continue|yield|raise|assert|global';
const TOKEN = new RegExp(
  `(#[^\\n]*)|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*')|\\b(\\d+(?:\\.\\d+)?)\\b|\\b(${KW})\\b|\\b([A-Za-z_]\\w*)(?=\\()`, 'g');

/** Minimal Python syntax highlighting → HTML. */
export function highlight(code) {
  let out = '', last = 0;
  for (const m of code.matchAll(TOKEN)) {
    out += esc(code.slice(last, m.index));
    const cls = m[1] ? 'com' : m[2] ? 'str' : m[3] ? 'num' : m[4] ? 'kw' : 'fn';
    out += `<span class="tok-${cls}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(code.slice(last));
}

/** 1-based inclusive line range covered by a text selection. */
export function lineRange(text, start, end) {
  if (end < start) [start, end] = [end, start];
  const startLine = text.slice(0, start).split('\n').length;
  let e = end;
  if (e > start && text[e - 1] === '\n') e -= 1; // selection ending at a line break doesn't include the next line
  const endLine = text.slice(0, e).split('\n').length;
  return [startLine, Math.max(startLine, endLine)];
}
