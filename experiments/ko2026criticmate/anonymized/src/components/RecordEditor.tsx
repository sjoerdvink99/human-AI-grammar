// Generic editor for a collection of records ([human modify] on `record*` representations).
import type { ReactNode } from "react";

export type Column<T> = {
  key: keyof T & string;
  label: string;
  type: "text" | "textarea" | "select" | "refs" | "score" | "readonly";
  options?: readonly string[];
  width?: string;
};

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  onChange?: (rows: T[]) => void; // omitted → read-only
  newRow?: () => T;
  rowStyle?: (row: T) => React.CSSProperties | undefined;
  extra?: (row: T) => ReactNode;
}

export function RecordEditor<T extends object>({ rows, columns, onChange, newRow, rowStyle, extra }: Props<T>) {
  const editable = !!onChange;
  const set = (i: number, key: keyof T, value: unknown) =>
    onChange?.(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));

  return (
    <div className="table-wrap">
      <table className="records">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ width: c.width }}>{c.label}</th>
            ))}
            {extra && <th />}
            {editable && <th style={{ width: 32 }} />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} style={rowStyle?.(row)}>
              {columns.map((c) => {
                const v = row[c.key] as unknown;
                if (!editable || c.type === "readonly")
                  return <td key={c.key} className="ro">{Array.isArray(v) ? v.join(", ") : String(v ?? "")}</td>;
                return (
                  <td key={c.key}>
                    {c.type === "text" && <input value={String(v ?? "")} onChange={(e) => set(i, c.key, e.target.value)} />}
                    {c.type === "textarea" && (
                      <textarea rows={2} value={String(v ?? "")} onChange={(e) => set(i, c.key, e.target.value)} />
                    )}
                    {c.type === "select" && (
                      <select value={String(v)} onChange={(e) => set(i, c.key, e.target.value)}>
                        {c.options!.map((o) => <option key={o}>{o}</option>)}
                      </select>
                    )}
                    {c.type === "score" && (
                      <div className="score-buttons">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button key={n} className={n === v ? "on" : ""} onClick={() => set(i, c.key, n)}>{n}</button>
                        ))}
                      </div>
                    )}
                    {c.type === "refs" && (
                      <input
                        value={(v as string[]).join(", ")}
                        placeholder="ids, comma separated"
                        onChange={(e) =>
                          set(i, c.key, e.target.value.split(",").map((s) => s.trim()).filter(Boolean))
                        }
                      />
                    )}
                  </td>
                );
              })}
              {extra && <td>{extra(row)}</td>}
              {editable && (
                <td>
                  <button className="icon" title="Delete" onClick={() => onChange!(rows.filter((_, j) => j !== i))}>×</button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {editable && newRow && (
        <button className="secondary small" onClick={() => onChange!([...rows, newRow()])}>+ Add row</button>
      )}
    </div>
  );
}

export function nextId(rows: { id: string }[], prefix: string): string {
  let n = rows.length + 1;
  const have = new Set(rows.map((r) => r.id));
  while (have.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}
