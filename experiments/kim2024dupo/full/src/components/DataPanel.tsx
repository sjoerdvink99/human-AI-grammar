// Process 1 input: data_1 (tabular) — choose a sample or upload a CSV, shown as a table.
import { useStore } from '../state/store';
import { SAMPLE_DATASETS, parseCsv } from '../data/samples';
import { defaultSettings } from '../authoring/settings';

export function DataPanel() {
  const dataset = useStore((s) => s.dataset);
  const setDataset = useStore((s) => s.setDataset);
  const setSettings = useStore((s) => s.setSettings);

  const choose = (name: string) => {
    const d = SAMPLE_DATASETS.find((x) => x.name === name);
    if (d) {
      setDataset(d);
      setSettings(defaultSettings(d));
    }
  };

  const upload = async (f: File) => {
    const d = parseCsv(f.name.replace(/\.csv$/i, ''), await f.text());
    if (!d.rows.length || d.columns.length < 2) {
      alert('The CSV needs at least two columns and one row.');
      return;
    }
    setDataset(d);
    setSettings(defaultSettings(d));
  };

  return (
    <section className="panel">
      <h3>Data</h3>
      <div className="row">
        <select value={dataset && SAMPLE_DATASETS.some((s) => s.name === dataset.name) ? dataset.name : ''} onChange={(e) => choose(e.target.value)}>
          <option value="" disabled>
            Choose a sample dataset…
          </option>
          {SAMPLE_DATASETS.map((d) => (
            <option key={d.name}>{d.name}</option>
          ))}
        </select>
        <label className="btn small">
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
      </div>
      {dataset && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {dataset.columns.map((c) => (
                  <th key={c.name}>
                    {c.name}
                    <span className={`type type-${c.type}`}>{c.type[0].toUpperCase()}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dataset.rows.slice(0, 8).map((r, i) => (
                <tr key={i}>
                  {dataset.columns.map((c) => (
                    <td key={c.name}>{String(r[c.name] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="muted">{dataset.rows.length} rows</div>
        </div>
      )}
    </section>
  );
}
