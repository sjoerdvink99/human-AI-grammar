/** P1 [human select] r1 → r2 */
import { ChangeEvent } from 'react';
import { Dataset, parseCsv } from '../lib/datasets';

interface Props {
  datasets: Dataset[];
  selected: Dataset | null;
  onSelect: (d: Dataset) => void;
  onAdd: (d: Dataset) => void;
  onError: (m: string) => void;
}

export function DatasetPicker({ datasets, selected, onSelect, onAdd, onError }: Props) {
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      onAdd(parseCsv(f.name.replace(/\.csv$/i, ''), await f.text()));
    } catch (err) {
      onError((err as Error).message);
    }
    e.target.value = '';
  };
  return (
    <div className="dataset-grid">
      {datasets.map((d) => (
        <button key={d.name} className={`dataset-card ${selected?.name === d.name ? 'active' : ''}`} onClick={() => onSelect(d)}>
          <strong>{d.name}</strong>
          <span className="muted">{d.description}</span>
          <table className="preview">
            <thead>
              <tr>
                {d.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.rows.slice(0, 3).map((r, k) => (
                <tr key={k}>
                  {r.map((v, j) => (
                    <td key={j}>{v.toFixed(2)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <span className="muted">{d.rows.length} rows</span>
        </button>
      ))}
      <label className="dataset-card upload">
        <strong>Upload CSV</strong>
        <span className="muted">Header row, numeric columns (2–15).</span>
        <input type="file" accept=".csv,text/csv" onChange={upload} />
      </label>
    </div>
  );
}
