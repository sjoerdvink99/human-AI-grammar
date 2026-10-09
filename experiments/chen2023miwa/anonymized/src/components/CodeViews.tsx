// r6 code view (syntax highlighted, stage-aware), r7 explanation list (P2 human select),
// and the r6 line diff used in the P4 proposal review.
import type { ChartCode, Explanation, StageName } from '../types';
import type { DiffLine } from '../tools/diff';

const TOKEN = /(\/\/.*$)|("(?:[^"\\]|\\.)*")|\b(const|for|of|return|typeof|undefined)\b|\b(\d+(?:\.\d+)?)\b|\b(scale\w+|axis\w+|createSvg)\b/gm;

export function highlight(code: string): (string | JSX.Element)[] {
  const out: (string | JSX.Element)[] = [];
  let last = 0, k = 0;
  for (const m of code.matchAll(TOKEN)) {
    if (m.index! > last) out.push(code.slice(last, m.index));
    const cls = m[1] ? 'tk-com' : m[2] ? 'tk-str' : m[3] ? 'tk-kw' : m[4] ? 'tk-num' : 'tk-fn';
    out.push(<span key={k++} className={cls}>{m[0]}</span>);
    last = m.index! + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}

export function CodeView({ code, activeStage }: { code: ChartCode; activeStage?: StageName | null }) {
  return (
    <div className="code">
      {code.stages.map((s) => (
        <div key={s.name} className={`code-stage ${activeStage === s.name ? 'active' : ''}`}>
          <div className="tk-com">{`// @stage ${s.name}`}</div>
          <pre>{highlight(s.code)}</pre>
        </div>
      ))}
    </div>
  );
}

export function ExplanationView({ explanation, selectedId, onSelect }: { explanation: Explanation; selectedId: string | null; onSelect?: (id: string | null) => void }) {
  const stages = Array.from(new Set(explanation.sentences.map((s) => s.stage)));
  return (
    <div className="explanation">
      {stages.map((stage) => (
        <div key={stage} className="ex-stage">
          <div className="ex-stage-name">{stage}</div>
          {explanation.sentences.filter((s) => s.stage === stage).map((s) => (
            <button
              key={s.id}
              className={`sentence ${selectedId === s.id ? 'selected' : ''}`}
              disabled={!onSelect}
              onClick={() => onSelect?.(selectedId === s.id ? null : s.id)}
            >
              {s.text}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export function DiffView({ lines }: { lines: DiffLine[] }) {
  return (
    <pre className="diff">
      {lines.map((l, i) => (
        <div key={i} className={`d-${l.kind}`}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}</div>
      ))}
    </pre>
  );
}
