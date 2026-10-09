// [human specify] attribute_constraints_1 (process 5).
import { useState } from 'react';
import type { AttributeConstraints } from '../../shared/types';

export function ConstraintsPanel({ categories, labels, onApply, onClear, active }: {
  categories: string[];
  labels: string[];
  onApply: (c: AttributeConstraints) => void;
  onClear: () => void;
  active: boolean;
}) {
  const [cats, setCats] = useState<string[]>([]);
  const [req, setReq] = useState<Record<string, number>>({});
  const [minNodes, setMinNodes] = useState('');
  const [maxNodes, setMaxNodes] = useState('');
  const apply = () =>
    onApply({
      categories: cats,
      requiredLabels: Object.entries(req).filter(([, v]) => v > 0).map(([label, min]) => ({ label, min })),
      minNodes: minNodes ? Number(minNodes) : undefined,
      maxNodes: maxNodes ? Number(maxNodes) : undefined,
    });
  return (
    <div className="panel constraints">
      <h4>Refine with constraints</h4>
      <div className="field">
        <span>Graph categories</span>
        <div className="chips">
          {categories.map((c) => (
            <label key={c} className={'chip' + (cats.includes(c) ? ' on' : '')}>
              <input type="checkbox" checked={cats.includes(c)} onChange={(e) => setCats(e.target.checked ? [...cats, c] : cats.filter((x) => x !== c))} />
              {c}
            </label>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Required node attributes (min. count)</span>
        <div className="chips">
          {labels.map((l) => (
            <label key={l} className="num">
              {l} ≥ <input type="number" min={0} max={20} value={req[l] ?? 0} onChange={(e) => setReq({ ...req, [l]: Number(e.target.value) })} />
            </label>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Graph size</span>
        <div className="chips">
          <label className="num">min <input type="number" min={0} value={minNodes} onChange={(e) => setMinNodes(e.target.value)} /></label>
          <label className="num">max <input type="number" min={0} value={maxNodes} onChange={(e) => setMaxNodes(e.target.value)} /></label>
        </div>
      </div>
      <div className="actions">
        <button className="primary" onClick={apply}>Apply filter</button>
        {active && <button onClick={onClear}>Clear filter</button>}
      </div>
    </div>
  );
}
