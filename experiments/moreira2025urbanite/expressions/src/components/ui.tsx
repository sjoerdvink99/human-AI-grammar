import Papa from 'papaparse';
import type { Row, Table } from '../../shared/types';
import { useStore } from '../store';

export function Busy({ k }: { k: string }) {
  const label = useStore((s) => s.busy[k]);
  const err = useStore((s) => s.errors[k]);
  if (label) return <div className="busy"><span className="spin" /> {label}</div>;
  if (err) return <div className="err">⚠ {err}</div>;
  return null;
}

export function parseCsv(name: string, text: string): Table {
  const res = Papa.parse<Row>(text, { header: true, dynamicTyping: true, skipEmptyLines: true });
  const columns = res.meta.fields ?? [];
  const rows = res.data.map((r) => {
    const o: Row = {};
    for (const c of columns) o[c] = r[c] === undefined || r[c] === '' ? null : r[c];
    return o;
  });
  return { name, columns, rows };
}

export async function loadSamples(): Promise<Table[]> {
  const names = ['sales.csv', 'customers.csv'];
  return Promise.all(names.map(async (n) => parseCsv(n, await (await fetch(`/samples/${n}`)).text())));
}

/** uploaded_data: dataset list with CSV upload. */
export function DatasetBar() {
  const datasets = useStore((s) => s.datasets);
  const set = useStore((s) => s.set);
  const upload = async (files: FileList | null) => {
    if (!files) return;
    const added: Table[] = [];
    for (const f of Array.from(files)) {
      const text = await f.text();
      added.push(f.name.endsWith('.json') ? jsonTable(f.name, text) : parseCsv(f.name, text));
    }
    const names = new Set(added.map((t) => t.name));
    set({ datasets: [...datasets.filter((d) => !names.has(d.name)), ...added] });
  };
  return (
    <div className="datasets">
      <span className="muted">Datasets:</span>
      {datasets.map((d) => (
        <span key={d.name} className="chip" title={d.columns.join(', ')}>
          {d.name} <span className="muted">{d.rows.length}×{d.columns.length}</span>
          <button className="x" title="Remove" onClick={() => set({ datasets: datasets.filter((x) => x !== d) })}>×</button>
        </span>
      ))}
      <label className="btn small">
        Upload CSV/JSON
        <input type="file" accept=".csv,.json" multiple hidden onChange={(e) => upload(e.target.files)} />
      </label>
      {datasets.length === 0 && <button className="small" onClick={async () => set({ datasets: await loadSamples() })}>Load sample data</button>}
    </div>
  );
}

function jsonTable(name: string, text: string): Table {
  const rows = JSON.parse(text) as Row[];
  if (!Array.isArray(rows)) throw new Error('JSON must be an array of objects');
  const columns: string[] = [];
  rows.forEach((r) => Object.keys(r).forEach((k) => !columns.includes(k) && columns.push(k)));
  return { name, columns, rows };
}
