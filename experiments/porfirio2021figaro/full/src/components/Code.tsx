// Minimal syntax highlighting for the trace DSL and the robot listing (formal representations).
const TOKEN = /("(?:[^"\\]|\\.)*")|(;[^\n]*)|\b(scene|on|when|do|ON|IF|GOTO|RESUME|SAY|GESTURE|MOVE|APPROACH|RETREAT|true|false|none)\b|(\.\w+)|([a-z_]+:[\w-]+|\bstart\b|\bapproach\b|\bleave\b)/g;

export function Code({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const cls = m[1] ? "tok-str" : m[2] ? "tok-com" : m[3] ? "tok-kw" : m[4] ? "tok-dir" : "tok-trig";
    parts.push(<span key={k++} className={cls}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return <pre className="code">{parts}</pre>;
}
