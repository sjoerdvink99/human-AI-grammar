/** r2 (Text Fields) and r29 (Table) input nodes */
import type { NodeProps } from '@xyflow/react';
import { useRef } from 'react';
import { useStore } from '../../store';
import type { TabularData, TextFieldsData } from '../../types';
import { parseCsv } from '../../engine/table';
import { Shell } from './Shell';

export function TextFieldsNode({ id, data }: NodeProps) {
  const d = data as unknown as TextFieldsData;
  const update = useStore((s) => s.updateData);
  const set = (fields: string[]) => update(id, { fields });
  return (
    <Shell id={id} kind="textfields" label={d.label} data={data} width={260}>
      {d.fields.map((f, i) => (
        <div key={i} className="row">
          <textarea
            className="nodrag nowheel"
            rows={Math.min(4, Math.max(1, Math.ceil(f.length / 32)))}
            value={f}
            placeholder={`value ${i + 1}`}
            onChange={(e) => set(d.fields.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <button className="nodrag icon" title="Remove" onClick={() => set(d.fields.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <button className="nodrag link" onClick={() => set([...d.fields, ''])}>
        + add field
      </button>
    </Shell>
  );
}

export function TabularNode({ id, data }: NodeProps) {
  const d = data as unknown as TabularData;
  const update = useStore((s) => s.updateData);
  const file = useRef<HTMLInputElement>(null);
  const setCell = (r: number, c: number, v: string) => update(id, { rows: d.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) });
  const setCol = (c: number, v: string) => update(id, { columns: d.columns.map((x, j) => (j === c ? v : x)) });
  return (
    <Shell id={id} kind="tabular" label={d.label} data={data} width={Math.max(300, d.columns.length * 130 + 40)}>
      <div className="table-wrap nowheel">
        <table className="edit-table">
          <thead>
            <tr>
              {d.columns.map((c, j) => (
                <th key={j}>
                  <input className="nodrag" value={c} onChange={(e) => setCol(j, e.target.value)} />
                </th>
              ))}
              <th>
                <button
                  className="nodrag icon"
                  title="Add column"
                  onClick={() => update(id, { columns: [...d.columns, `col${d.columns.length + 1}`], rows: d.rows.map((r) => [...r, '']) })}
                >
                  +
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>
                    <textarea className="nodrag" rows={1} value={cell} onChange={(e) => setCell(i, j, e.target.value)} />
                  </td>
                ))}
                <td>
                  <button className="nodrag icon" title="Remove row" onClick={() => update(id, { rows: d.rows.filter((_, k) => k !== i) })}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="nodrag link" onClick={() => update(id, { rows: [...d.rows, d.columns.map(() => '')] })}>
          + add row
        </button>
        <button className="nodrag link" onClick={() => file.current?.click()}>
          import CSV
        </button>
        <input
          ref={file}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const t = parseCsv(await f.text());
            if (t.columns.length) update(id, { columns: t.columns, rows: t.rows });
            e.target.value = '';
          }}
        />
      </div>
      <div className="hint">
        A prompt variable <code>{'{name}'}</code> takes the column with that name. Other columns travel along as <code>{'{#column}'}</code>.
      </div>
    </Shell>
  );
}
