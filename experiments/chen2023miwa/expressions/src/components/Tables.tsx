import { useState } from 'react';
import type { DataTable, InputData } from '../types';

/** scraped_data: read-only table with CSV export */
export function DataTableView({ data, title, emptyText }: { data: DataTable; title: string; emptyText: string }) {
  const csv = () => {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const text = [data.columns.map(esc).join(','), ...data.rows.map((r) => data.columns.map((c) => esc(r[c] ?? '')).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = 'scraped_data.csv';
    a.click();
  };
  return (
    <section className="card">
      <header className="card-head">
        <h3>{title}</h3>
        <span className="muted">{data.rows.length} rows</span>
        {data.rows.length > 0 && (
          <button className="small" onClick={csv}>
            Download CSV
          </button>
        )}
      </header>
      {data.rows.length === 0 ? (
        <p className="muted">{emptyText}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                {data.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  {data.columns.map((c) => (
                    <td key={c} className={!(r[c] ?? '').trim() ? 'empty-cell' : ''}>
                      {r[c] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function parseCsv(text: string): InputData {
  const lines: string[][] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cells: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (q) {
        if (ch === '"' && raw[i + 1] === '"') (cur += '"'), i++;
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',' || ch === '\t') cells.push(cur), (cur = '');
      else cur += ch;
    }
    cells.push(cur);
    lines.push(cells.map((c) => c.trim()));
  }
  const [head = ['value'], ...rows] = lines;
  return { columns: head, rows: rows.map((r) => head.map((_, i) => r[i] ?? '')) };
}

/** input_data: editable table */
export function InputDataTable({ data, onChange }: { data: InputData; onChange: (d: InputData) => void }) {
  const [importing, setImporting] = useState(false);
  const [csv, setCsv] = useState('');
  const setCell = (r: number, c: number, v: string) =>
    onChange({ ...data, rows: data.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) });
  const setCol = (c: number, v: string) => onChange({ ...data, columns: data.columns.map((x, j) => (j === c ? v.replace(/\s+/g, '_') : x)) });
  return (
    <section className="card">
      <header className="card-head">
        <h3>Input data</h3>
        <span className="muted">{data.rows.length} rows</span>
        <button className="small" onClick={() => onChange({ ...data, rows: [...data.rows, data.columns.map(() => '')] })}>
          + Row
        </button>
        <button className="small" onClick={() => onChange({ columns: [...data.columns, `col${data.columns.length + 1}`], rows: data.rows.map((r) => [...r, '']) })}>
          + Column
        </button>
        <button className="small" onClick={() => setImporting((x) => !x)}>
          Paste CSV
        </button>
      </header>
      {importing && (
        <div className="csv-import">
          <textarea rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={'query\nspace\ngarden'} />
          <button
            className="small"
            onClick={() => {
              onChange(parseCsv(csv));
              setImporting(false);
            }}
          >
            Replace input data
          </button>
        </div>
      )}
      <div className="table-wrap">
        <table className="editable">
          <thead>
            <tr>
              {data.columns.map((c, j) => (
                <th key={j}>
                  <input value={c} onChange={(e) => setCol(j, e.target.value)} aria-label="Column name" />
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>
                    <input value={v} onChange={(e) => setCell(i, j, e.target.value)} />
                  </td>
                ))}
                <td>
                  <button className="icon" title="Delete row" onClick={() => onChange({ ...data, rows: data.rows.filter((_, k) => k !== i) })}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
