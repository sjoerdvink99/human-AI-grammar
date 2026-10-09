import type { Row, Table } from '../types';

interface Props {
  table: Table;
  onChange?: (t: Table) => void;
  readOnlyColumns?: string[];
  highlightColumns?: string[];
  selectedRowId?: string | null;
  onSelectRow?: (id: string) => void;
  rowBadge?: (row: Row) => React.ReactNode;
  removableColumns?: boolean;
}

/** Generic tabular view; editable cells when onChange is given. */
export function EditableTable({ table, onChange, readOnlyColumns = ['id'], highlightColumns = [], selectedRowId, onSelectRow, rowBadge, removableColumns }: Props) {
  const setCell = (rowId: string, col: string, value: string) =>
    onChange?.({ ...table, rows: table.rows.map((r) => (r.id === rowId ? { ...r, [col]: value } : r)) });
  const removeColumn = (col: string) =>
    onChange?.({ columns: table.columns.filter((c) => c !== col), rows: table.rows.map(({ [col]: _x, ...r }) => r as Row) });
  return (
    <div className="table-wrap">
      <table className="grid">
        <thead>
          <tr>
            {rowBadge && <th></th>}
            {table.columns.map((c) => (
              <th key={c} className={highlightColumns.includes(c) ? 'hl' : ''}>
                {c}
                {removableColumns && onChange && !readOnlyColumns.includes(c) && (
                  <button className="x" title="Remove column" onClick={() => removeColumn(c)}>×</button>
                )}
              </th>
            ))}
            {onChange && <th></th>}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.id} className={selectedRowId === r.id ? 'selected' : onSelectRow ? 'clickable' : ''} onClick={() => onSelectRow?.(r.id)}>
              {rowBadge && <td className="badge-cell">{rowBadge(r)}</td>}
              {table.columns.map((c) => (
                <td key={c} className={highlightColumns.includes(c) ? 'hl' : ''}>
                  {onChange && !readOnlyColumns.includes(c) ? (
                    <input value={String(r[c] ?? '')} onChange={(e) => setCell(r.id, c, e.target.value)} />
                  ) : (
                    <span>{String(r[c] ?? '')}</span>
                  )}
                </td>
              ))}
              {onChange && (
                <td>
                  <button className="x" title="Remove row" onClick={() => onChange({ ...table, rows: table.rows.filter((x) => x.id !== r.id) })}>×</button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
