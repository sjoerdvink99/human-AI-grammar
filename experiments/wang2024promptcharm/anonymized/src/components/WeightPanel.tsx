import { useEffect, useState } from 'react';
import type { HistoryRecord } from '../types';

/** Process 7: human select (r33* keywords) + human specify (r34 weight) -> model_2 generate. */
export function WeightPanel({ current, onGenerate, busy }: { current?: HistoryRecord; onGenerate: (keys: string[], w: number) => void; busy: boolean }) {
  const [selected, setSelected] = useState<string[]>([]); // r33*
  const [weight, setWeight] = useState(1.5); // r34
  useEffect(() => setSelected([]), [current?.id]);

  if (!current) return <p className="hint">Generate an image first.</p>;
  const toggle = (k: string) => setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));

  return (
    <div className="panel">
      <p className="hint">Pick keywords and change how strongly the image should express them. The seed of the current version is reused.</p>
      <div className="chips">
        {current.keywords.map((k) => (
          <button key={k.text} className={`chip ${selected.includes(k.text) ? 'selected' : ''}`} onClick={() => toggle(k.text)}>
            {k.text}
            {Math.abs(k.weight - 1) > 1e-6 && <span className="badge">×{k.weight.toFixed(1)}</span>}
          </button>
        ))}
      </div>
      <label className="slider">
        Weight <input type="range" min={0.3} max={2} step={0.1} value={weight} onChange={(e) => setWeight(Number(e.target.value))} />
        <strong>×{weight.toFixed(1)}</strong>
        <span className="hint">{weight < 1 ? 'less' : weight > 1 ? 'more' : 'neutral'}</span>
      </label>
      <button className="primary" disabled={busy || !selected.length} onClick={() => onGenerate(selected, weight)}>
        Generate with weights
      </button>
    </div>
  );
}
