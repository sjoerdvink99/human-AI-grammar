// Editable SQL with syntax highlighting (textarea over a highlighted <pre>).
import { useRef, type ReactNode } from 'react';

const KEYWORDS = /\b(select|from|where|group|by|order|having|limit|offset|with|as|and|or|not|in|is|null|join|left|right|inner|outer|on|case|when|then|else|end|distinct|union|all|asc|desc|between|like|cast|over|partition|count|sum|avg|min|max|round|strftime|substr|coalesce|abs|lag|lead|rank|row_number|dense_rank|ntile|real|integer|text|create|view)\b/gi;

export function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(--[^\n]*)|('(?:[^']|'')*')|("(?:[^"]|"")*")|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]+)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(code))) {
    if (m.index > lastIdx) out.push(code.slice(lastIdx, m.index));
    const [tok] = m;
    let cls = '';
    if (m[1]) cls = 'tk-comment';
    else if (m[2]) cls = 'tk-string';
    else if (m[3]) cls = 'tk-ident';
    else if (m[4]) cls = 'tk-number';
    else if (m[5] && new RegExp(`^${KEYWORDS.source}$`, 'i').test(tok)) cls = 'tk-keyword';
    out.push(cls ? <span key={k++} className={cls}>{tok}</span> : tok);
    lastIdx = m.index + tok.length;
  }
  out.push(code.slice(lastIdx));
  return out;
}

export function CodeEditor({ value, onChange, readOnly, rows = 10 }: { value: string; onChange?: (v: string) => void; readOnly?: boolean; rows?: number }) {
  const pre = useRef<HTMLPreElement>(null);
  return (
    <div className="code-editor" style={{ minHeight: rows * 18 + 16 }}>
      <pre ref={pre} aria-hidden>{highlight(value)}{'\n'}</pre>
      <textarea
        spellCheck={false}
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange?.(e.target.value)}
        onScroll={(e) => {
          if (pre.current) {
            pre.current.scrollTop = e.currentTarget.scrollTop;
            pre.current.scrollLeft = e.currentTarget.scrollLeft;
          }
        }}
      />
    </div>
  );
}
