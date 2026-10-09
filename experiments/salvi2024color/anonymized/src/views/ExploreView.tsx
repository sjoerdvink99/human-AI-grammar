import { useState } from 'react';
import { Legend, ScatterPlot } from '../components/ScatterPlot';
import { generateVariants } from '../engine/generate';
import type { AppState } from '../state';
import type { Variant } from '../engine/types';

/** Process 3: r1 → [tool generate] r5* → [tool translate] r6* → [human select] r7 + r8. */
export function ExploreView({ app, onPicked }: { app: AppState; onPicked: () => void }) {
  const { spec, variants, setVariants, working, setWorking } = app;
  const [count, setCount] = useState(6);
  const [round, setRound] = useState(0);

  // P3 [human select] → r7_1, r8_1. Pins refer to row numbers of the previous working dataset, so they are dropped.
  const pick = (v: Variant) => {
    const cs = app.constraints.filter((c) => c.kind !== 'pin');
    app.setConstraints(cs);
    setWorking([{ table: v.table, constraints: cs, note: `picked ${v.id}` }]);
    onPicked();
  };

  const generate = () => {
    const next = round + 1;
    setRound(next);
    setVariants(generateVariants({ ...spec, seed: spec.seed + next * 31 }, count));
  };

  return (
    <section className="panel">
      <h2>Variants <span className="id">r5*</span> / <span className="id">r6*</span></h2>
      <p className="muted small">Draw several candidate datasets from the specification alone and pick one to refine.</p>
      <div className="buttons">
        <label className="inline">
          how many
          <input type="number" min={2} max={12} value={count} onChange={(e) => setCount(Math.max(2, Math.min(12, Number(e.target.value) || 6)))} />
        </label>
        <button className="primary" onClick={generate}>{variants ? 'Generate new variants' : 'Generate variants'}</button>
        {working.length > 0 && <span className="muted small">A working dataset is already selected; choosing another replaces it.</span>}
      </div>
      <Legend spec={spec} />
      {variants && (
        <div className="gallery">
          {variants.map((v) => (
            <div key={v.id} className="variant">
              <button
                className="thumb"
                title="Use this variant"
                onClick={() => pick(v)}
              >
                <ScatterPlot table={v.table} spec={spec} width={240} height={180} compact />
              </button>
              <div className="small">
                <strong>{v.id.replace('_', ' ')}</strong>
                <ul className="summary">{v.summary.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
              <button onClick={() => pick(v)}>Use this variant</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
