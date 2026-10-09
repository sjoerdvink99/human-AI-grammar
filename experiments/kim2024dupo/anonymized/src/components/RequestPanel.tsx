// Process 2, human specify: r3 → r3 + r5 (chart request / hard constraints) + r6 (soft-constraint weights)
import { current, useApp } from '../store';
import { CHANNELS, HARD_CONSTRAINTS, MARKS, SOFT_CONSTRAINTS, type HardConstraint, type SoftConstraint } from '../types';

function toggle<T>(xs: T[], x: T) {
  return xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];
}

export function RequestPanel() {
  const { r3_schema, r5_request: req, r6_weights, setRequest, setWeight, revertWeights, p2_recommend, lastLearned } = useApp();
  if (!r3_schema) return null;
  const w = current(r6_weights)!;

  return (
    <section className="panel">
      <h2>
        <span className="step">2</span> Request <span className="rid">r5 · r6</span>
      </h2>
      <h3>Fields of interest</h3>
      <div className="chips">
        {r3_schema.fields.map((f) => (
          <button key={f.name} className={`chip ${req.fields.includes(f.name) ? 'on' : ''}`} onClick={() => setRequest({ fields: toggle(req.fields, f.name) })}>
            <span className={`dot type-${f.type}`} />
            {f.name}
          </button>
        ))}
      </div>
      <h3>Allowed marks</h3>
      <div className="chips">
        {MARKS.map((m) => (
          <button key={m} className={`chip ${req.marks.includes(m) ? 'on' : ''}`} onClick={() => setRequest({ marks: toggle(req.marks, m) })}>
            {m}
          </button>
        ))}
      </div>
      <h3>Allowed channels</h3>
      <div className="chips">
        {CHANNELS.map((c) => (
          <button key={c} className={`chip ${req.channels.includes(c) ? 'on' : ''}`} onClick={() => setRequest({ channels: toggle(req.channels, c) })}>
            {c}
          </button>
        ))}
      </div>
      <div className="row gap small wrap">
        <label>
          Extra fields{' '}
          <select value={req.maxExtraFields} onChange={(e) => setRequest({ maxExtraFields: Number(e.target.value) })}>
            {[0, 1, 2].map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
        <label>
          Show top{' '}
          <select value={req.topK} onChange={(e) => setRequest({ topK: Number(e.target.value) })}>
            {[6, 12, 18, 24].map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <details>
        <summary>Hard constraints ({Object.values(req.hard).filter(Boolean).length} on)</summary>
        {(Object.keys(HARD_CONSTRAINTS) as HardConstraint[]).map((k) => (
          <label key={k} className="check small">
            <input type="checkbox" checked={req.hard[k]} onChange={() => setRequest({ hard: { ...req.hard, [k]: !req.hard[k] } })} />
            <span>
              <code>{k}</code> — {HARD_CONSTRAINTS[k]}
            </span>
          </label>
        ))}
      </details>
      <details open={!!lastLearned}>
        <summary>
          Preference weights <span className="rid">r6_{w.version}</span>
        </summary>
        <div className="weights">
          {(Object.keys(SOFT_CONSTRAINTS) as SoftConstraint[]).map((k) => (
            <label key={k} className={`weight ${lastLearned?.includes(k) ? 'learned' : ''}`} title={SOFT_CONSTRAINTS[k]}>
              <span className="wname">{k}</span>
              <input type="range" min={0} max={12} step={1} value={w.value[k]} onChange={(e) => setWeight(k, Number(e.target.value))} />
              <span className="wval">{w.value[k]}</span>
            </label>
          ))}
        </div>
        <div className="versions">
          {r6_weights.map((v) => (
            <div key={v.version} className={`version ${v.version === w.version ? 'cur' : ''}`}>
              <span>r6_{v.version}</span>
              <span className="muted tiny">{v.note}</span>
              {v.version !== w.version && (
                <button className="link" onClick={() => revertWeights(v.version)}>
                  restore
                </button>
              )}
            </div>
          ))}
        </div>
      </details>
      <button className="primary" onClick={p2_recommend} disabled={!req.marks.length || !req.channels.length}>
        Recommend charts
      </button>
    </section>
  );
}
