// script_1 (formal): the synthesized program with light syntax colouring.
import type { ReactNode } from 'react';
import type { Program } from '../lib/dsl.ts';
import { printProgram } from '../lib/dsl.ts';

const TOKEN = /("(?:[^"\\]|\\.)*")|(\b(?:foreachRow|foreach|paginate|in|from|goto|scrape|click|enter|goBack|row|input|next)\b)|(\/[\w\[\]\/.-]*|\b[a-z_][\w]*\/[\w\[\]\/.-]+)|(->|[{}()=,])|(\d+)/g;

function colour(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const cls = m[1] ? 'tk-str' : m[2] ? 'tk-kw' : m[3] ? 'tk-path' : m[4] ? 'tk-punct' : 'tk-num';
    out.push(<span key={m.index} className={cls}>{m[0]}</span>);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

export function ScriptView({ program, activeStmt, changed }: { program: Program; activeStmt?: string | null; changed?: Set<string> }) {
  const lines = printProgram(program);
  if (!lines.length) return <p className="empty">No script yet.</p>;
  return (
    <pre className="script">
      {lines.map((l, i) => (
        <div key={i} className={`line ${l.stmtId && l.stmtId === activeStmt ? 'active' : ''} ${l.stmtId && changed?.has(l.stmtId) ? 'changed' : ''}`}>
          <span className="gutter">{l.stmtId ?? ''}</span>
          <span>{'  '.repeat(l.depth)}{colour(l.text)}</span>
        </div>
      ))}
    </pre>
  );
}
