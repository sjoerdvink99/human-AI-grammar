// Formal-medium rendering: JavaScript with lightweight syntax highlighting and optional per-line marks.
import { Fragment } from 'react';

const KW = /^(const|let|var|function|return|if|else|for|while|do|of|in|new|switch|case|break|continue|default|throw|try|catch|finally|typeof|instanceof|null|undefined|true|false|this|class|extends)$/;
const TOKEN = /(\/\/.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/(?![*/])(?:\\.|\[[^\]]*\]|[^/\\\n])+\/[gimsuy]*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b)/gm;

export function highlight(line: string) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of line.matchAll(TOKEN)) {
    const t = m[0];
    if (m.index! > last) parts.push(<Fragment key={k++}>{line.slice(last, m.index)}</Fragment>);
    const cls = t.startsWith('//') || t.startsWith('/*') ? 'tk-com' : /^["'`]/.test(t) ? 'tk-str' : t.startsWith('/') ? 'tk-re' : /^\d/.test(t) ? 'tk-num' : KW.test(t) ? 'tk-kw' : undefined;
    parts.push(cls ? <span key={k++} className={cls}>{t}</span> : <Fragment key={k++}>{t}</Fragment>);
    last = m.index! + t.length;
  }
  if (last < line.length) parts.push(<Fragment key={k++}>{line.slice(last)}</Fragment>);
  return parts;
}

export function Code({ code, marks, maxHeight }: { code: string; marks?: (string | undefined)[]; maxHeight?: number }) {
  return (
    <pre className="code" style={{ maxHeight }}>
      {code.split('\n').map((l, i) => (
        <div key={i} className={`ln ${marks?.[i] ?? ''}`}>
          {highlight(l)}
          {'\n'}
        </div>
      ))}
    </pre>
  );
}
