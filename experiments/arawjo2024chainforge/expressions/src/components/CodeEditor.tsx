import { Fragment } from 'react';

const TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(function|return|const|let|var|if|else|for|while|of|in|new|true|false|null|undefined|typeof|=>)\b|\b(\d+(?:\.\d+)?)\b/g;

function highlight(code: string) {
  const parts: JSX.Element[] = [];
  let last = 0;
  let k = 0;
  for (const m of code.matchAll(TOKEN_RE)) {
    if (m.index! > last) parts.push(<Fragment key={k++}>{code.slice(last, m.index)}</Fragment>);
    const cls = m[1] ? 'tok-comment' : m[2] ? 'tok-string' : m[3] ? 'tok-keyword' : 'tok-number';
    parts.push(
      <span key={k++} className={cls}>
        {m[0]}
      </span>,
    );
    last = m.index! + m[0].length;
  }
  parts.push(<Fragment key={k++}>{code.slice(last) + '\n'}</Fragment>);
  return parts;
}

/** evaluation_code (formal): a textarea over a syntax-highlighted copy of its text. */
export function CodeEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="code-editor nodrag nowheel">
      <pre aria-hidden>{highlight(value)}</pre>
      <textarea
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const t = e.currentTarget;
            const s = t.selectionStart;
            onChange(value.slice(0, s) + '  ' + value.slice(t.selectionEnd));
            requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
          }
        }}
      />
    </div>
  );
}
