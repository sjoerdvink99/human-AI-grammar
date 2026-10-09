import { useState } from 'react';
import type { AttributeConstraints } from '../shared/types';
import { EMPTY_CONSTRAINTS } from '../shared/filter';

/** [human specify] -> (attribute_constraints_1: instruction record) */
export function FilterPanel({ scenes, labels, onApply, onClear, active }: {
  scenes: string[];
  labels: string[];
  onApply: (c: AttributeConstraints) => void;
  onClear: () => void;
  active: boolean;
}) {
  const [c, setC] = useState<AttributeConstraints>(EMPTY_CONSTRAINTS);
  const num = (v: string) => (v === '' ? null : Number(v));
  const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  return (
    <div className="panel">
      <h3>Filter by attributes</h3>
      <label>Scene</label>
      <div className="chips">
        {scenes.map((s) => (
          <button key={s} className={c.scenes.includes(s) ? 'chip on' : 'chip'} onClick={() => setC({ ...c, scenes: toggle(c.scenes, s) })}>{s}</button>
        ))}
      </div>
      <label>Must also contain labels</label>
      <div className="chips">
        {labels.map((l) => (
          <button key={l} className={c.requiredLabels.includes(l) ? 'chip on' : 'chip'} onClick={() => setC({ ...c, requiredLabels: toggle(c.requiredLabels, l) })}>{l}</button>
        ))}
      </div>
      <div className="form-row">
        <label>Nodes ≥ <input type="number" min={1} value={c.minNodes ?? ''} onChange={(e) => setC({ ...c, minNodes: num(e.target.value) })} /></label>
        <label>Nodes ≤ <input type="number" min={1} value={c.maxNodes ?? ''} onChange={(e) => setC({ ...c, maxNodes: num(e.target.value) })} /></label>
      </div>
      <div className="form-row">
        <label>Matched area ≥ <input type="number" step={0.05} min={0} max={1} value={c.minMatchedArea ?? ''} onChange={(e) => setC({ ...c, minMatchedArea: num(e.target.value) })} /></label>
        <label>Confidence ≥ <input type="number" step={0.05} min={0} max={1} value={c.minConfidence ?? ''} onChange={(e) => setC({ ...c, minConfidence: num(e.target.value) })} /></label>
      </div>
      <div className="form-row">
        <button className="primary" onClick={() => onApply(c)}>Apply filter</button>
        {active && <button onClick={() => { setC(EMPTY_CONSTRAINTS); onClear(); }}>Clear</button>}
      </div>
    </div>
  );
}
