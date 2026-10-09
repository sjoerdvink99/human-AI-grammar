// specification (formal): Vega-Lite JSON with lightweight syntax highlighting.
import type { VegaLiteSpec } from '../../shared/types.ts';

const TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/g;

export function SpecView({ spec }: { spec: VegaLiteSpec }) {
  const text = JSON.stringify(spec, null, 2);
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    parts.push(text.slice(last, m.index));
    const cls = m[1] ? (m[2] ? 'tok-key' : 'tok-str') : m[3] ? 'tok-lit' : 'tok-num';
    parts.push(
      <span key={m.index} className={cls}>
        {m[1] ?? m[0]}
      </span>,
    );
    if (m[2]) parts.push(m[2]);
    last = m.index! + m[0].length;
  }
  parts.push(text.slice(last));
  return (
    <div className="spec">
      <button className="small secondary copy" onClick={() => navigator.clipboard?.writeText(text)}>
        Copy
      </button>
      <pre>{parts}</pre>
    </div>
  );
}
