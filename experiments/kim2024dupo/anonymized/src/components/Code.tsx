// Syntax highlighting for the formal representations (constraint programs, answer sets, Vega-Lite JSON, edit scripts).
import type { ReactNode } from 'react';

const RULES: [RegExp, string][] = [
  [/%.*$/, 'tk-comment'],
  [/"(?:[^"\\]|\\.)*"(?=\s*:)/, 'tk-key'],
  [/"(?:[^"\\]|\\.)*"/, 'tk-string'],
  [/\b(field|mark|channel|slot|hard|soft|anchor|maxedits|optimize|top|optional|extra|aggregate|bin|card|target|layout|set|add|remove|toggle|swap)\b/, 'tk-keyword'],
  [/\b[a-z_]+(?=\()/, 'tk-pred'],
  [/-?\b\d+(\.\d+)?\b/, 'tk-number'],
  [/\?/, 'tk-wild'],
];

function highlightLine(line: string, key: number): ReactNode {
  const out: ReactNode[] = [];
  let rest = line;
  let i = 0;
  while (rest.length) {
    let best: { idx: number; len: number; cls: string } | null = null;
    for (const [re, cls] of RULES) {
      const m = re.exec(rest);
      if (m && (best === null || m.index < best.idx)) best = { idx: m.index, len: m[0].length, cls };
    }
    if (!best || best.len === 0) {
      out.push(rest);
      break;
    }
    if (best.idx > 0) out.push(rest.slice(0, best.idx));
    out.push(
      <span key={i++} className={best.cls}>
        {rest.slice(best.idx, best.idx + best.len)}
      </span>,
    );
    rest = rest.slice(best.idx + best.len);
  }
  return (
    <div key={key} className="code-line">
      {out}
    </div>
  );
}

export function Code({ text, maxHeight }: { text: string; maxHeight?: number }) {
  return (
    <pre className="code" style={maxHeight ? { maxHeight } : undefined}>
      {text.split('\n').map(highlightLine)}
    </pre>
  );
}
