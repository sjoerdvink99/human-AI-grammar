import { useState } from 'react';
import type { Cell, DatasetSpec, Table } from '../engine/types';

interface Props {
  table: Table;
  spec?: DatasetSpec;
  pageSize?: number;
  /** when set, cells are editable (human modify) */
  onEditCell?: (row: number, column: string, value: Cell) => void;
  pinned?: Set<string>;
  highlightRow?: number | null;
}

/** Tabular artifacts rendered as a paged table; editable for P5 [human modify]. */
export function DataTable({ table, spec, pageSize = 25, onEditCell, pinned, highlightRow }: Props) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(table.rows.length / pageSize));
  const p = Math.min(page, pages - 1);
  const start = p * pageSize;
  const rows = table.rows.slice(start, start + pageSize);

  const commit = (i: number, col: string, raw: string) => {
    const colSpec = spec?.columns.find((c) => c.name === col);
    const old = table.rows[i][col];
    let value: Cell = raw;
    if (colSpec?.type === 'numeric' || (!colSpec && typeof old === 'number')) {
      const n = Number(raw);
      if (raw.trim() === '' || !Number.isFinite(n)) return;
      value = n;
    }
    if (value !== old) onEditCell?.(i, col, value);
  };

  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th>#</th>
            {table.columns.map((c) => <th key={c}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => {
            const i = start + k;
            return (
              <tr key={i} className={highlightRow === i ? 'hl' : undefined}>
                <td className="muted">{i + 1}</td>
                {table.columns.map((c) => {
                  const colSpec = spec?.columns.find((s) => s.name === c);
                  const isPinned = pinned?.has(`${i}:${c}`);
                  return (
                    <td key={c} className={isPinned ? 'pinned' : undefined} title={isPinned ? 'pinned by an edit constraint' : undefined}>
                      {onEditCell ? (
                        colSpec?.type === 'categorical' ? (
                          <select value={String(r[c])} onChange={(e) => commit(i, c, e.target.value)}>
                            {colSpec.categories.map((k) => <option key={k}>{k}</option>)}
                          </select>
                        ) : (
                          <input
                            key={`${i}:${c}:${r[c]}`}
                            defaultValue={String(r[c] ?? '')}
                            onBlur={(e) => commit(i, c, e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                          />
                        )
                      ) : (
                        String(r[c] ?? '')
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="pager">
        <button onClick={() => setPage(Math.max(0, p - 1))} disabled={p === 0}>‹</button>
        <span className="muted small">
          rows {table.rows.length ? start + 1 : 0}–{Math.min(table.rows.length, start + pageSize)} of {table.rows.length}
        </span>
        <button onClick={() => setPage(Math.min(pages - 1, p + 1))} disabled={p >= pages - 1}>›</button>
      </div>
    </div>
  );
}
