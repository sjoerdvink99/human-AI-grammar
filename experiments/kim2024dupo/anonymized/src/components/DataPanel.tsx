// Process 1: r1 (table) → [human specify] r2 → [tool_1 execute] r3 → [tool_5 translate] r4
import { csvParse } from 'd3-dsv';
import { useApp } from '../store';
import type { FieldType } from '../types';
import { VegaChart, fieldSummarySpec } from '../tools/tool5_render';
import { sampleHousing } from '../data/sample';

const TYPES: (FieldType | 'auto')[] = ['auto', 'quantitative', 'temporal', 'ordinal', 'nominal'];

export function DataPanel() {
  const { r1_table, r2_profileOptions: opts, r3_schema, setTable, setProfileOptions, p1_profile } = useApp();

  const onFile = async (file: File) => {
    const text = await file.text();
    const parsed = csvParse(text);
    setTable({ name: file.name, columns: parsed.columns, rows: parsed.map((r) => ({ ...r })) });
  };

  const toggleCol = (c: string) =>
    setProfileOptions({
      includedColumns: opts.includedColumns.includes(c) ? opts.includedColumns.filter((x) => x !== c) : [...opts.includedColumns, c],
    });

  return (
    <section className="panel">
      <h2>
        <span className="step">1</span> Data <span className="rid">r1 · r2 · r3 · r4</span>
      </h2>
      <div className="row gap">
        <label className="btn ghost">
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
        <button className="ghost" onClick={() => setTable(sampleHousing())}>
          Sample data
        </button>
      </div>
      <div className="muted small">
        <b>{r1_table.name}</b> — {r1_table.rows.length} rows × {r1_table.columns.length} columns
      </div>
      <details>
        <summary>Preview table (r1)</summary>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>{r1_table.columns.map((c) => <th key={c}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {r1_table.rows.slice(0, 8).map((r, i) => (
                <tr key={i}>{r1_table.columns.map((c) => <td key={c}>{String(r[c] ?? '')}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <h3>Profile options (r2)</h3>
      <div className="col-list">
        {r1_table.columns.map((c) => (
          <div key={c} className="col-opt">
            <label>
              <input type="checkbox" checked={opts.includedColumns.includes(c)} onChange={() => toggleCol(c)} /> {c}
            </label>
            <select
              value={opts.typeOverrides[c] ?? 'auto'}
              onChange={(e) => setProfileOptions({ typeOverrides: { ...opts.typeOverrides, [c]: e.target.value as FieldType | 'auto' } })}
            >
              {TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
        ))}
      </div>
      <label className="row gap small">
        Row limit (0 = all)
        <input type="number" min={0} value={opts.rowLimit} onChange={(e) => setProfileOptions({ rowLimit: Number(e.target.value) })} style={{ width: 80 }} />
      </label>
      <button className="primary" onClick={p1_profile} disabled={!opts.includedColumns.length}>
        Profile data
      </button>

      {r3_schema && (
        <>
          <h3>Field profiles (r3 → r4)</h3>
          <div className="field-cards">
            {r3_schema.fields.map((f) => (
              <div key={f.name} className="field-card">
                <div className="row between">
                  <b>{f.name}</b>
                  <span className={`type type-${f.type}`}>{f.type}</span>
                </div>
                <div className="muted tiny">
                  {f.cardinality} distinct{f.missing ? ` · ${f.missing} missing` : ''}
                  {f.min !== undefined && ` · ${fmt(f.min)} – ${fmt(f.max)}`}
                  {f.mean !== undefined && ` · mean ${fmt(f.mean)}`}
                </div>
                <VegaChart spec={fieldSummarySpec(f)} rows={r3_schema.rows} width={220} height={60} />
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

const fmt = (v: unknown) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : String(v));
