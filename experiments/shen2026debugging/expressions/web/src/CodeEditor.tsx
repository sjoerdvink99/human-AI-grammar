// Formal-medium editor: a textarea with a syntax-highlighted JSON overlay.
import { useRef } from 'react';

function escape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function highlightJson(src: string): string {
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let out = '';
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    out += escape(src.slice(last, m.index));
    if (m[1]) out += `<span class="${m[2] ? 'tk-key' : 'tk-str'}">${escape(m[1])}</span>${m[2] ? escape(m[2]) : ''}`;
    else if (m[3]) out += `<span class="tk-kw">${m[3]}</span>`;
    else out += `<span class="tk-num">${m[4]}</span>`;
    last = re.lastIndex;
  }
  return out + escape(src.slice(last)) + '\n';
}

export function CodeEditor(props: {
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  minHeight?: number;
  label?: string;
}) {
  const pre = useRef<HTMLPreElement>(null);
  return (
    <div className="code-editor" style={{ minHeight: props.minHeight ?? 160 }}>
      <pre ref={pre} aria-hidden dangerouslySetInnerHTML={{ __html: highlightJson(props.value) }} />
      <textarea
        aria-label={props.label ?? 'code'}
        spellCheck={false}
        value={props.value}
        readOnly={props.readOnly}
        onChange={(e) => props.onChange?.(e.target.value)}
        onScroll={(e) => {
          if (pre.current) {
            pre.current.scrollTop = e.currentTarget.scrollTop;
            pre.current.scrollLeft = e.currentTarget.scrollLeft;
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Tab' && props.onChange) {
            e.preventDefault();
            const t = e.currentTarget;
            const { selectionStart: s, selectionEnd: en } = t;
            const v = t.value.slice(0, s) + '  ' + t.value.slice(en);
            props.onChange(v);
            requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
          }
        }}
      />
    </div>
  );
}

export function CodeBlock({ value, maxHeight }: { value: string; maxHeight?: number }) {
  return (
    <pre className="code-block" style={{ maxHeight }} dangerouslySetInnerHTML={{ __html: highlightJson(value) }} />
  );
}
