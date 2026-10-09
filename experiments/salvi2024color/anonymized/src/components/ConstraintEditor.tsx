import { defaultDistribution } from '../engine/generate';
import { describeConstraint } from '../engine/constraints';
import { newId } from '../engine/random';
import type { Constraint, DatasetSpec, Shape } from '../engine/types';

const SHAPES: Shape[] = ['normal', 'uniform', 'skewed', 'bimodal'];

interface Props {
  spec: DatasetSpec;
  constraints: Constraint[];
  onChange: (c: Constraint[]) => void;
  /** read-only list (used to show r2_3 / r2_4 in the refine view) */
  readOnly?: boolean;
}

/** r2* — the collection of constraint records. Supports human specify (adding) and human modify (editing). */
export function ConstraintEditor({ spec, constraints, onChange, readOnly }: Props) {
  const numeric = spec.columns.filter((c) => c.type === 'numeric');
  const categorical = spec.columns.filter((c) => c.type === 'categorical');
  const update = (i: number, c: Constraint) => onChange(constraints.map((x, j) => (j === i ? c : x)));
  const remove = (i: number) => onChange(constraints.filter((_, j) => j !== i));
  const known = (col: string) => spec.columns.some((c) => c.name === col);

  const addDistribution = () => {
    const col = numeric.find((c) => !constraints.some((k) => k.kind === 'distribution' && k.column === c.name)) ?? numeric[0];
    if (col && col.type === 'numeric') onChange([...constraints, { id: newId(), source: 'user', ...defaultDistribution(col) }]);
  };
  const addCorrelation = () => {
    if (numeric.length < 2) return;
    onChange([...constraints, { id: newId(), source: 'user', kind: 'correlation', a: numeric[0].name, b: numeric[1].name, r: 0.5 }]);
  };
  const addCategorical = () => {
    const col = categorical[0];
    if (!col || col.type !== 'categorical') return;
    onChange([...constraints, { id: newId(), source: 'user', kind: 'categorical', column: col.name, weights: Object.fromEntries(col.categories.map((c) => [c, 1])) }]);
  };

  return (
    <div className="constraints">
      {constraints.length === 0 && <p className="muted">No constraints yet.</p>}
      <ul>
        {constraints.map((c, i) => {
          const stale = (c.kind === 'correlation' ? [c.a, c.b] : c.kind === 'region' ? [c.x, c.y] : [c.column]).some((n) => !known(n));
          return (
            <li key={c.id} className={`constraint ${c.source}`}>
              <div className="constraint-head">
                <span className="tag">{c.kind}</span>
                <span className="tag source">{c.source}</span>
                {stale && <span className="warn small">refers to a column not in r1 — ignored</span>}
                {!readOnly && <button className="icon" title="Remove" onClick={() => remove(i)}>×</button>}
              </div>
              {readOnly || c.kind === 'region' || c.kind === 'pin' ? (
                <div className="small">{describeConstraint(c)}</div>
              ) : c.kind === 'distribution' ? (
                <div className="fields">
                  <select value={c.column} onChange={(e) => update(i, { ...c, column: e.target.value })}>
                    {numeric.map((n) => <option key={n.name}>{n.name}</option>)}
                  </select>
                  <select value={c.shape} onChange={(e) => update(i, { ...c, shape: e.target.value as Shape })}>
                    {SHAPES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                  <label>mean <input type="number" value={c.mean} onChange={(e) => update(i, { ...c, mean: Number(e.target.value) })} /></label>
                  <label>sd <input type="number" min={0} value={c.sd} onChange={(e) => update(i, { ...c, sd: Math.max(0, Number(e.target.value)) })} /></label>
                </div>
              ) : c.kind === 'correlation' ? (
                <div className="fields">
                  <select value={c.a} onChange={(e) => update(i, { ...c, a: e.target.value })}>
                    {numeric.map((n) => <option key={n.name}>{n.name}</option>)}
                  </select>
                  <select value={c.b} onChange={(e) => update(i, { ...c, b: e.target.value })}>
                    {numeric.map((n) => <option key={n.name}>{n.name}</option>)}
                  </select>
                  <label className="grow">
                    r = {c.r.toFixed(2)}
                    <input type="range" min={-0.95} max={0.95} step={0.05} value={c.r} onChange={(e) => update(i, { ...c, r: Number(e.target.value) })} />
                  </label>
                  {c.a === c.b && <span className="warn small">pick two different columns</span>}
                </div>
              ) : (
                <div className="fields">
                  <select
                    value={c.column}
                    onChange={(e) => {
                      const col = categorical.find((x) => x.name === e.target.value);
                      update(i, { ...c, column: e.target.value, weights: col && col.type === 'categorical' ? Object.fromEntries(col.categories.map((k) => [k, 1])) : {} });
                    }}
                  >
                    {categorical.map((n) => <option key={n.name}>{n.name}</option>)}
                  </select>
                  {(() => {
                    const col = categorical.find((x) => x.name === c.column);
                    const cats = col && col.type === 'categorical' ? col.categories : Object.keys(c.weights);
                    return cats.map((k) => (
                      <label key={k}>
                        {k}
                        <input type="number" min={0} step={0.5} value={c.weights[k] ?? 1} onChange={(e) => update(i, { ...c, weights: { ...c.weights, [k]: Math.max(0, Number(e.target.value)) } })} />
                      </label>
                    ));
                  })()}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <div className="buttons">
          <button onClick={addDistribution} disabled={!numeric.length}>+ Distribution</button>
          <button onClick={addCorrelation} disabled={numeric.length < 2}>+ Correlation</button>
          <button onClick={addCategorical} disabled={!categorical.length}>+ Category weights</button>
        </div>
      )}
    </div>
  );
}
