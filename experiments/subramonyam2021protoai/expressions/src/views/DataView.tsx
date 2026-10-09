// persona_data_1 editing and process 4: [human specify] desired_outputs_1.
import { useState } from 'react';
import type { CatalogModel, Row, Table } from '../types';
import { parseCsv } from '../tools';
import { uid } from '../state';
import { EditableTable } from './EditableTable';

interface Props {
  persona: Table;
  setPersona: (t: Table) => void;
  desired: Table;
  setDesired: (t: Table) => void;
  catalog: CatalogModel[];
}

/** Keep desired_outputs rows aligned with persona rows (same ids, persona name shown). */
export function syncDesired(persona: Table, desired: Table): Table {
  const byId = new Map(desired.rows.map((r) => [r.id, r]));
  const cols = desired.columns.includes('name') ? desired.columns : ['id', 'name', ...desired.columns.filter((c) => c !== 'id')];
  return {
    columns: cols,
    rows: persona.rows.map((p) => {
      const old = byId.get(p.id);
      const row: Row = { id: p.id, name: String(p.name ?? p.id) };
      for (const c of cols) if (c !== 'id' && c !== 'name') row[c] = old?.[c] ?? '';
      return row;
    }),
  };
}

export function DataView({ persona, setPersona, desired, setDesired, catalog }: Props) {
  const [newCol, setNewCol] = useState('');
  const [newDesired, setNewDesired] = useState('');
  const [csv, setCsv] = useState('');
  const [showCsv, setShowCsv] = useState(false);
  const outputNames = Array.from(new Set(catalog.flatMap((m) => m.outputs.map((o) => o.name))));
  const synced = syncDesired(persona, desired);

  const addRow = () => {
    const row: Row = { id: 'p' + uid() };
    persona.columns.forEach((c) => c !== 'id' && (row[c] = ''));
    setPersona({ ...persona, rows: [...persona.rows, row] });
  };
  const addColumn = () => {
    const c = newCol.trim();
    if (!c || persona.columns.includes(c)) return;
    setPersona({ columns: [...persona.columns, c], rows: persona.rows.map((r) => ({ ...r, [c]: '' })) });
    setNewCol('');
  };
  const addDesired = () => {
    const c = newDesired.trim();
    if (!c || synced.columns.includes(c)) return;
    setDesired({ columns: [...synced.columns, c], rows: synced.rows.map((r) => ({ ...r, [c]: '' })) });
    setNewDesired('');
  };
  const importCsv = () => {
    const t = parseCsv(csv);
    if (t.rows.length) setPersona(t);
    setShowCsv(false);
    setCsv('');
  };

  return (
    <div className="page">
      <section className="card">
        <header>
          <h2>Persona data <span className="id">persona_data</span></h2>
          <div className="row gap">
            <button onClick={addRow}>+ Row</button>
            <input placeholder="new column" value={newCol} onChange={(e) => setNewCol(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addColumn()} />
            <button onClick={addColumn}>+ Column</button>
            <button onClick={() => setShowCsv(!showCsv)}>Import CSV…</button>
          </div>
        </header>
        {showCsv && (
          <div className="csv">
            <p className="muted">Paste CSV with a header row, or choose a file. This replaces the persona table.</p>
            <input type="file" accept=".csv,text/csv" onChange={async (e) => setCsv(await e.target.files?.[0]?.text() ?? '')} />
            <textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="name,age,review&#10;Ana,31,Great product" />
            <button className="primary" onClick={importCsv} disabled={!csv.trim()}>Replace persona data</button>
          </div>
        )}
        <EditableTable table={persona} onChange={setPersona} removableColumns />
      </section>

      <section className="card">
        <header>
          <h2>Desired outputs <span className="id">desired_outputs</span></h2>
          <div className="row gap">
            <input list="output-names" placeholder="output field (e.g. sentiment)" value={newDesired} onChange={(e) => setNewDesired(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addDesired()} />
            <datalist id="output-names">{outputNames.map((n) => <option key={n} value={n} />)}</datalist>
            <button onClick={addDesired}>+ Desired field</button>
          </div>
        </header>
        <p className="muted">
          For each persona, write what you would want the model to output. Column names must match a model output field
          ({outputNames.join(', ')}). Differences become <b>mismatch</b> error tags when testing the prototype.
        </p>
        <EditableTable table={synced} onChange={setDesired} readOnlyColumns={['id', 'name']} removableColumns />
      </section>
    </div>
  );
}
