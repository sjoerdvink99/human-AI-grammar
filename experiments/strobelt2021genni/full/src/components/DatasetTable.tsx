import { FIELDS, type Row } from '../../shared/dataset.ts';

/** dataset_1 (tabular). Clicking a row is process 1's [human select] → input_1. */
export function DatasetTable({ rows, selected, onSelect }: { rows: Row[]; selected?: string; onSelect: (r: Row) => void }) {
  return (
    <div className="table-wrap">
      <table className="dataset">
        <thead>
          <tr>
            <th>#</th>
            {FIELDS.map((f) => (
              <th key={f.name}>{f.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === selected ? 'sel' : ''} onClick={() => onSelect(r)}>
              <td>{r.id}</td>
              {FIELDS.map((f) => (
                <td key={f.name}>{r[f.name] || <span className="muted">–</span>}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RecordCard({ row }: { row: Row }) {
  return (
    <div className="record">
      {FIELDS.filter((f) => row[f.name]).map((f) => (
        <span key={f.name} className="kv">
          <b>{f.name}</b> {row[f.name]}
        </span>
      ))}
    </div>
  );
}
