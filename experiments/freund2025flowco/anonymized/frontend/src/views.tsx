// Small display components shared by the panels.
import type { Preview } from "./types";

const KW = new Set(
  "def return if elif else for while in not and or import from as with try except finally raise lambda None True False is assert pass break continue class yield".split(" "),
);

/** Formal media (r4, r5, r9, r12, r19, r23) — Python with lightweight syntax highlighting. */
export function Code({ code, maxHeight = 260 }: { code: string; maxHeight?: number }) {
  const parts: JSX.Element[] = [];
  const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) parts.push(<span key={k++}>{code.slice(last, m.index)}</span>);
    const cls = m[1] ? "c-com" : m[2] ? "c-str" : m[3] ? "c-num" : KW.has(m[4]) ? "c-kw" : ["pd", "np", "plt", "df", "inputs", "outputs"].includes(m[4]) ? "c-lib" : "";
    parts.push(<span key={k++} className={cls}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  parts.push(<span key={k++}>{code.slice(last)}</span>);
  return (
    <pre className="code" style={{ maxHeight }}>
      {parts}
    </pre>
  );
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/\.?0+$/, "");
  return String(v);
}

export function Table({ columns, rows, max = 20 }: { columns: string[]; rows: unknown[][]; max?: number }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, max).map((r, i) => (
            <tr key={i}>{r.map((v, j) => <td key={j} className={typeof v === "number" ? "num" : ""}>{cell(v)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A record output preview (part of r6, r10, r13). */
export function PreviewView({ p }: { p?: Preview }) {
  if (!p) return null;
  if (p.kind === "table")
    return (
      <div>
        <div className="muted small">table · {p.shape[0]} rows × {p.shape[1]} columns</div>
        <Table columns={p.columns} rows={p.rows} max={10} />
      </div>
    );
  if (p.kind === "value") return <div className="value-big">{cell(p.value)}</div>;
  if (p.kind === "object") return <pre className="code small">{p.value}</pre>;
  return <div className="muted small">no return value</div>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="spinner">
      <span className="dot" /> {label}
    </div>
  );
}
