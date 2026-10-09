// (table: artifact tabular) and (table_context: artifact record)
import type { Table, TableContext } from '../../shared/types.ts';

const TYPE_BADGE: Record<string, string> = { quantitative: 'Q', nominal: 'N', ordinal: 'O', temporal: 'T' };

export function TablePanel(props: {
  tables: string[];
  table: Table | null;
  tableContext: TableContext | null;
  error: string | null;
  onPick: (name: string) => void;
  onUpload: (f: File) => void;
}) {
  const { tables, table, tableContext, error } = props;
  return (
    <div className="card table-panel">
      <div className="label">Table</div>
      <div className="row">
        <select value={table?.name ?? ''} onChange={(e) => props.onPick(e.target.value)}>
          <option value="" disabled>
            choose…
          </option>
          {tables.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <label className="ghost button">
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && props.onUpload(e.target.files[0])} />
        </label>
      </div>
      {error && <div className="error small">{error}</div>}
      {tableContext && (
        <>
          <div className="label">
            Columns <span className="muted">· {tableContext.rowCount} rows</span>
          </div>
          <ul className="columns">
            {tableContext.columns.map((c) => (
              <li key={c.name} title={`${c.distinct} distinct; e.g. ${c.samples.join(', ')}`}>
                <span className={`badge t-${c.type}`}>{TYPE_BADGE[c.type]}</span> {c.name}
                <span className="muted small">
                  {c.min !== undefined ? ` ${c.min}–${c.max}` : ` ${c.distinct} values`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {table && (
        <>
          <div className="label">Preview</div>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  {table.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.slice(0, 50).map((r, i) => (
                  <tr key={i}>
                    {table.columns.map((c) => (
                      <td key={c}>{String(r[c] ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
