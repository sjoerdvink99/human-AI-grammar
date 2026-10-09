import type { MaybeValue, Value } from "../engine/types";

/** Renders text, collections (as lists), and records (as field tables / links). */
export function ValueView({ value, compact }: { value: MaybeValue | undefined; compact?: boolean }) {
  if (value === null || value === undefined) return <span className="muted">— (no value: branch not taken)</span>;
  if (typeof value === "string") return <div className={compact ? "val-text compact" : "val-text"}>{value}</div>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="muted">(empty list)</span>;
    return (
      <ol className="val-list">
        {value.map((v, i) => (
          <li key={i}>
            <ValueView value={v} compact={compact} />
          </li>
        ))}
      </ol>
    );
  }
  const rec = value as Record<string, Value>;
  return (
    <table className="val-rec">
      <tbody>
        {Object.entries(rec).map(([k, v]) => (
          <tr key={k}>
            <th>{k}</th>
            <td>
              {k === "url" && typeof v === "string" ? (
                <a href={v} target="_blank" rel="noreferrer">
                  {v}
                </a>
              ) : (
                <ValueView value={v} compact />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function preview(v: MaybeValue | undefined, n = 90): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v.length > n ? v.slice(0, n) + "…" : v;
  if (Array.isArray(v)) return `[${v.length}] ` + preview(v[0] ?? "", n - 6);
  const s = JSON.stringify(v);
  return s.length > n ? s.slice(0, n) + "…" : s;
}

/** Value <-> editable text (P5 editing of intermediate outputs). */
export function toEditable(v: MaybeValue): { text: string; mode: "text" | "lines" | "json" } {
  if (typeof v === "string") return { text: v, mode: "text" };
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return { text: (v as string[]).join("\n"), mode: "lines" };
  return { text: JSON.stringify(v, null, 2), mode: "json" };
}

export function fromEditable(text: string, mode: "text" | "lines" | "json"): MaybeValue {
  if (mode === "text") return text;
  if (mode === "lines") return text.split("\n").map((l) => l.trim()).filter(Boolean);
  return JSON.parse(text);
}
