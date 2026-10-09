// input_values* (TextFields, incl. nested inner templates) and benchmark_dataset (Tabular Data)
import { useEffect, useRef } from 'react';
import { useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { NodeShell, InPort, OutPort, useUpdate } from './common';
import { templateVars } from '../lib/template';

export function TextFieldsNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const fields: string[] = d.fields ?? [''];
  const vars = [...new Set(fields.flatMap(templateVars))];
  const updateInternals = useUpdateNodeInternals();
  useEffect(() => updateInternals(id), [vars.join('|')]);
  return (
    <NodeShell id={id} data={d} kind="TextFields" color="#3b82f6" width={280}>
      <OutPort label="values" />
      {vars.map((v) => <InPort key={v} id={v} label={`{${v}}`} />)}
      <div className="nodrag">
        {fields.map((f, i) => (
          <div key={i} className="field-row">
            <textarea rows={Math.min(4, Math.max(1, Math.ceil(f.length / 34)))} value={f} placeholder="value or template with {var}"
              onChange={(e) => update({ fields: fields.map((x, k) => (k === i ? e.target.value : x)) })} />
            <button className="icon-btn" onClick={() => update({ fields: fields.filter((_, k) => k !== i) })}>✕</button>
          </div>
        ))}
        <button className="add-btn" onClick={() => update({ fields: [...fields, ''] })}>+ field</button>
      </div>
    </NodeShell>
  );
}

/** Minimal CSV parser (quoted fields, commas, newlines). */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

export function TabularNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const fileRef = useRef<HTMLInputElement>(null);
  const columns: string[] = d.columns ?? [];
  const rows: Record<string, string>[] = d.rows ?? [];
  const setCell = (i: number, c: string, v: string) => update({ rows: rows.map((r, k) => (k === i ? { ...r, [c]: v } : r)) });
  const renameCol = (old: string, nu: string) =>
    update({ columns: columns.map((c) => (c === old ? nu : c)), rows: rows.map((r) => { const { [old]: v, ...rest } = r; return { ...rest, [nu]: v ?? '' }; }) });
  const importFile = async (f: File) => {
    const [header, ...body] = parseCSV(await f.text());
    if (!header) return;
    update({ columns: header, rows: body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? '']))) });
  };
  return (
    <NodeShell id={id} data={d} kind="Tabular Data" color="#0ea5e9" width={420}>
      <OutPort label="rows (column = variable name)" />
      <div className="nodrag table-editor nowheel">
        <table>
          <thead><tr>{columns.map((c) => <th key={c}><input value={c} onChange={(e) => renameCol(c, e.target.value)} /></th>)}<th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {columns.map((c) => <td key={c}><input value={r[c] ?? ''} onChange={(e) => setCell(i, c, e.target.value)} /></td>)}
                <td><button className="icon-btn" onClick={() => update({ rows: rows.filter((_, k) => k !== i) })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row-btns nodrag">
        <button className="add-btn" onClick={() => update({ rows: [...rows, Object.fromEntries(columns.map((c) => [c, '']))] })}>+ row</button>
        <button className="add-btn" onClick={() => { let n = 'column', k = 2; while (columns.includes(n)) n = `column${k++}`; update({ columns: [...columns, n] }); }}>+ column</button>
        <button className="add-btn" onClick={() => fileRef.current?.click()}>Import CSV…</button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
      </div>
      <div className="muted tiny">Rows stay together: columns of one table are never crossed. All columns are available as metavariables ({'{#col}'}) and to evaluators.</div>
    </NodeShell>
  );
}
