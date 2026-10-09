// Process 1: r1* -> [human modify] -> r1* + r2* -> [tool_1 extract] -> r1* + r3*
import { useState } from 'react';
import type { ExampleTable, OutputSpec, Table } from '../types';
import { safeTableName, tableFromCsv } from '../tools';
import { DataTable, Panel } from './common';

export function TablesPanel({ tables, setTables }: { tables: Table[]; setTables: (t: Table[]) => void }) {
  const [active, setActive] = useState(0);
  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    const next = [...tables];
    for (const f of Array.from(files)) next.push(tableFromCsv(safeTableName(f.name, next.map((t) => t.name)), await f.text()));
    setTables(next);
    setActive(next.length - 1);
  };
  const loadSamples = async () => {
    const names = ['orders', 'customers'];
    const loaded = await Promise.all(names.map(async (n) => tableFromCsv(n, await (await fetch(`/samples/${n}.csv`)).text())));
    setTables(loaded);
    setActive(0);
  };
  const t = tables[Math.min(active, tables.length - 1)];
  return (
    <Panel title="Source tables" tag="r1*" actions={<>
      <label className="btn">Upload CSV<input type="file" accept=".csv,text/csv" multiple hidden onChange={(e) => onFiles(e.target.files)} /></label>
      <button className="ghost" onClick={loadSamples}>Load sample data</button>
    </>}>
      {!tables.length && <p className="muted">Upload one or more CSV files, or load the sample data.</p>}
      {tables.length > 0 && <div className="tabs">
        {tables.map((x, i) => (
          <span key={x.name} className={i === active ? 'tab on' : 'tab'} onClick={() => setActive(i)}>
            {x.name}<button className="x" title="Remove table" onClick={(e) => { e.stopPropagation(); setTables(tables.filter((_, j) => j !== i)); setActive(0); }}>×</button>
          </span>
        ))}
      </div>}
      {t && <DataTable columns={t.columns} rows={t.rows} max={8} />}
    </Panel>
  );
}

/** r2: editable target-table sketch; tool_1 extract turns sketches into r3 specs */
export function ExamplePanel({ tables, examples, setExamples, specs, onExtract }: {
  tables: Table[]; examples: ExampleTable[]; setExamples: (e: ExampleTable[]) => void; specs: OutputSpec[]; onExtract: () => void;
}) {
  const update = (i: number, fn: (e: ExampleTable) => ExampleTable) => setExamples(examples.map((e, j) => (j === i ? fn(e) : e)));
  const add = () => setExamples([...examples, { name: examples.length ? `result_${examples.length + 1}` : 'result', columns: ['', ''], rows: [['', '']] }]);
  const allColumns = [...new Set(tables.flatMap((t) => t.columns))];
  return (
    <Panel title="Target sketch" tag="P1 · r2* → r3*" actions={<>
      <button className="ghost" onClick={add}>+ Sketch</button>
      <button onClick={onExtract} disabled={!examples.length}>Extract spec</button>
    </>}>
      <p className="muted small">Optional. Sketch what the output should look like: column names and a few example values.</p>
      <datalist id="source-cols">{allColumns.map((c) => <option key={c} value={c} />)}</datalist>
      {examples.map((e, i) => (
        <div key={i} className="sketch">
          <div className="row">
            <input className="name" value={e.name} onChange={(ev) => update(i, (x) => ({ ...x, name: ev.target.value }))} />
            <button className="ghost small" onClick={() => update(i, (x) => ({ ...x, columns: [...x.columns, ''], rows: x.rows.map((r) => [...r, '']) }))}>+ col</button>
            <button className="ghost small" onClick={() => update(i, (x) => ({ ...x, rows: [...x.rows, x.columns.map(() => '')] }))}>+ row</button>
            <button className="ghost small" onClick={() => setExamples(examples.filter((_, j) => j !== i))}>remove</button>
          </div>
          <table className="sketch-grid">
            <thead><tr>{e.columns.map((c, ci) => (
              <th key={ci}><input list="source-cols" placeholder="column" value={c} onChange={(ev) => update(i, (x) => ({ ...x, columns: x.columns.map((cc, k) => (k === ci ? ev.target.value : cc)) }))} /></th>
            ))}</tr></thead>
            <tbody>{e.rows.map((r, ri) => (
              <tr key={ri}>{r.map((v, ci) => (
                <td key={ci}><input placeholder="example" value={v} onChange={(ev) => update(i, (x) => ({ ...x, rows: x.rows.map((rr, k) => (k === ri ? rr.map((vv, m) => (m === ci ? ev.target.value : vv)) : rr)) }))} /></td>
              ))}</tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      {specs.length > 0 && <div className="specs">
        <div className="label">Output spec <span className="tag">r3*</span></div>
        {specs.map((s) => (
          <div key={s.name} className="spec"><b>{s.name}</b>: {s.columns.map((c) => <span key={c.name} className="chip">{c.name} <i>{c.type}</i></span>)}</div>
        ))}
      </div>}
    </Panel>
  );
}
