import Papa from 'papaparse';
import { useStore, itemsFrom, type NodeDataMap } from '../store';
import { templateVars } from '../engine/templates';
import { Shell, useNodeData } from './Shell';

/** input_values* (and inner_templates* when values contain {vars}, process 3) */
export function TextFieldsNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['textFields']>(id);
  // subscribe to graph changes so the instantiated preview stays current
  useStore((s) => s.edges);
  useStore((s) => s.nodes);
  useStore((s) => s.outputs);
  const vars = [...new Set(data.values.flatMap(templateVars))];
  const instantiated = vars.length ? itemsFrom(id, 'out') : [];
  const setValue = (i: number, v: string) => update({ values: data.values.map((x, j) => (j === i ? v : x)) });

  return (
    <Shell id={id} type="textFields" inputs={vars.map((v) => ({ id: `var:${v}`, label: `{${v}}` }))} outputs={[{ id: 'out', label: 'values' }]}>
      {data.values.map((v, i) => (
        <div key={i} className="field-row">
          <textarea className="nodrag" rows={Math.min(4, Math.max(1, v.split('\n').length))} value={v} placeholder="A value (may contain {var} to make it a nested template)" onChange={(e) => setValue(i, e.target.value)} />
          <button className="icon-btn" title="Remove value" onClick={() => update({ values: data.values.filter((_, j) => j !== i) })}>
            −
          </button>
        </div>
      ))}
      <button className="small-btn nodrag" onClick={() => update({ values: [...data.values, ''] })}>
        + Add value
      </button>
      {vars.length > 0 && (
        <details className="preview nodrag">
          <summary>
            Nested template: {instantiated.length} instantiated value{instantiated.length === 1 ? '' : 's'}
          </summary>
          <ul>
            {instantiated.slice(0, 30).map((it, i) => (
              <li key={i}>{it.text}</li>
            ))}
          </ul>
        </details>
      )}
    </Shell>
  );
}

/** benchmark_dataset (process 6) */
export function TableNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['table']>(id);
  const { columns, rows } = data.table;
  const setTable = (t: Partial<typeof data.table>) => update({ table: { ...data.table, ...t } });

  const importCsv = (file: File) =>
    Papa.parse<string[]>(file, {
      skipEmptyLines: true,
      complete: (res) => {
        const [head, ...body] = res.data;
        if (!head) return;
        setTable({ columns: head.map((h, i) => h.trim() || `col${i + 1}`), rows: body.map((r) => head.map((_, i) => r[i] ?? '')) });
      },
    });

  return (
    <Shell id={id} type="table" width={460} outputs={columns.map((c) => ({ id: `col:${c}`, label: c }))}>
      <div className="table-wrap nodrag nowheel">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((c, ci) => (
                <th key={ci}>
                  <input
                    value={c}
                    onChange={(e) => setTable({ columns: columns.map((x, j) => (j === ci ? e.target.value : x)) })}
                  />
                </th>
              ))}
              <th>
                <button className="icon-btn" title="Add column" onClick={() => setTable({ columns: [...columns, `col${columns.length + 1}`], rows: rows.map((r) => [...r, '']) })}>
                  +
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri}>
                {columns.map((_, ci) => (
                  <td key={ci}>
                    <input
                      value={r[ci] ?? ''}
                      onChange={(e) => setTable({ rows: rows.map((row, j) => (j === ri ? columns.map((_, k) => (k === ci ? e.target.value : row[k] ?? '')) : row)) })}
                    />
                  </td>
                ))}
                <td>
                  <button className="icon-btn" title="Delete row" onClick={() => setTable({ rows: rows.filter((_, j) => j !== ri) })}>
                    −
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row-buttons nodrag">
        <button className="small-btn" onClick={() => setTable({ rows: [...rows, columns.map(() => '')] })}>
          + Row
        </button>
        <label className="small-btn file-btn">
          Import CSV
          <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
        </label>
        <span className="muted">{rows.length} rows · connect a column to a prompt variable; other columns travel along as metavariables</span>
      </div>
    </Shell>
  );
}
