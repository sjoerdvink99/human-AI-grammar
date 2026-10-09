// `artifact formal`: code with lightweight syntax highlighting; editable only where the design has a human modify it.
import { useRef, type ReactNode } from 'react';

const KEYWORDS = new Set(
  'let const var function return if else for while do break continue new class this true false null undefined of in switch case default typeof'.split(' '),
);
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;

export function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const cls = m[1] ? 'tk-comment' : m[2] ? 'tk-string' : m[3] ? 'tk-number' : KEYWORDS.has(m[4]) ? 'tk-keyword' : null;
    out.push(cls ? <span key={k++} className={cls}>{m[0]}</span> : m[0]);
    last = m.index + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}

interface Props {
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  minHeight?: number;
}

export default function CodeEditor({ value, onChange, readOnly, minHeight = 160 }: Props) {
  const preRef = useRef<HTMLPreElement>(null);
  if (readOnly) {
    return (
      <pre className="code code-readonly" style={{ minHeight }}>
        {highlight(value)}
      </pre>
    );
  }
  return (
    <div className="code-editor" style={{ minHeight }}>
      <pre ref={preRef} className="code" aria-hidden>
        {highlight(value)}
        {'\n'}
      </pre>
      <textarea
        spellCheck={false}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        onScroll={(e) => {
          if (preRef.current) {
            preRef.current.scrollTop = e.currentTarget.scrollTop;
            preRef.current.scrollLeft = e.currentTarget.scrollLeft;
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const t = e.currentTarget;
            const { selectionStart: s, selectionEnd: en } = t;
            const next = value.slice(0, s) + '  ' + value.slice(en);
            onChange?.(next);
            requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
          }
        }}
      />
    </div>
  );
}
