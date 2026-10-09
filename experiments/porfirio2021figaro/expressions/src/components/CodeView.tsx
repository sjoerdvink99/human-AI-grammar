import type { ReactNode } from 'react';

/** Minimal syntax highlighting for traces and compiled programs. */
export function CodeView({ source }: { source: string }) {
  return (
    <pre className="code">
      {source.split('\n').map((line, i) => (
        <div key={i}>{highlight(line)}</div>
      ))}
    </pre>
  );
}

const TOKEN =
  /(#.*$)|("[^"]*")|\b(program|initial|state|on|do|after|wait|act|end|final)\b|\b(human|robot)\b|\b(S\d+)\b|(\.(?:move|say|gesture))\b/g;

function highlight(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : m[4] ? `a ${m[4]}` : m[5] ? 'n' : 'f';
    out.push(
      <span key={m.index} className={`tok-${cls}`}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  if (!out.length) out.push(' ');
  return out;
}
