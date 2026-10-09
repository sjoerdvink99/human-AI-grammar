import type { ColumnSpec, DatasetSpec } from '../engine/types';

/** r1 — dataset specification form (human specify). Shared by every process. */
export function SpecEditor({ spec, onChange }: { spec: DatasetSpec; onChange: (s: DatasetSpec) => void }) {
  const setCol = (i: number, c: ColumnSpec) => {
    const old = spec.columns[i];
    const columns = spec.columns.map((x, j) => (j === i ? c : x));
    const ren = (n: string | null) => (n === old.name ? c.name : n);
    onChange({ ...spec, columns, plot: { x: ren(spec.plot.x)!, y: ren(spec.plot.y)!, color: ren(spec.plot.color) } });
  };
  const numeric = spec.columns.filter((c) => c.type === 'numeric');
  const categorical = spec.columns.filter((c) => c.type === 'categorical');
  const uniqueName = () => {
    let i = spec.columns.length + 1;
    while (spec.columns.some((c) => c.name === `col${i}`)) i++;
    return `col${i}`;
  };

  return (
    <div className="spec">
      <h2>Dataset specification <span className="id">r1</span></h2>
      <label>
        Name
        <input value={spec.name} onChange={(e) => onChange({ ...spec, name: e.target.value })} />
      </label>
      <div className="row2">
        <label>
          Rows
          <input type="number" min={1} max={20000} value={spec.rowCount} onChange={(e) => onChange({ ...spec, rowCount: Math.max(1, Math.min(20000, Number(e.target.value) || 1)) })} />
        </label>
        <label>
          Seed
          <input type="number" value={spec.seed} onChange={(e) => onChange({ ...spec, seed: Number(e.target.value) || 0 })} />
        </label>
      </div>

      <h3>Columns</h3>
      {spec.columns.map((c, i) => (
        <div key={`${i}-${c.type}`} className="col-spec">
          <div className="row2">
            <input aria-label="column name" value={c.name} onChange={(e) => setCol(i, { ...c, name: e.target.value.replace(/[,"\n]/g, '') })} />
            <select
              aria-label="column type"
              value={c.type}
              onChange={(e) =>
                setCol(i, e.target.value === 'numeric' ? { name: c.name, type: 'numeric', min: 0, max: 100 } : { name: c.name, type: 'categorical', categories: ['a', 'b', 'c'] })
              }
            >
              <option value="numeric">numeric</option>
              <option value="categorical">categorical</option>
            </select>
            <button className="icon" title="Remove column" disabled={spec.columns.length <= 2} onClick={() => onChange({ ...spec, columns: spec.columns.filter((_, j) => j !== i) })}>
              ×
            </button>
          </div>
          {c.type === 'numeric' ? (
            <div className="row2 small">
              <label>min <input type="number" value={c.min} onChange={(e) => setCol(i, { ...c, min: Number(e.target.value) })} /></label>
              <label>max <input type="number" value={c.max} onChange={(e) => setCol(i, { ...c, max: Number(e.target.value) })} /></label>
            </div>
          ) : (
            <label className="small">
              categories
              <input
                defaultValue={c.categories.join(', ')}
                onBlur={(e) => setCol(i, { ...c, categories: [...new Set(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))] })}
              />
            </label>
          )}
        </div>
      ))}
      <button onClick={() => onChange({ ...spec, columns: [...spec.columns, { name: uniqueName(), type: 'numeric', min: 0, max: 100 }] })}>+ Add column</button>

      <h3>Plot</h3>
      <div className="row3 small">
        <label>
          x
          <select value={spec.plot.x} onChange={(e) => onChange({ ...spec, plot: { ...spec.plot, x: e.target.value } })}>
            {numeric.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
        <label>
          y
          <select value={spec.plot.y} onChange={(e) => onChange({ ...spec, plot: { ...spec.plot, y: e.target.value } })}>
            {numeric.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
        <label>
          color
          <select value={spec.plot.color ?? ''} onChange={(e) => onChange({ ...spec, plot: { ...spec.plot, color: e.target.value || null } })}>
            <option value="">none</option>
            {categorical.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
      </div>
      {numeric.length < 2 && <p className="warn">Add at least two numeric columns to plot.</p>}
    </div>
  );
}
