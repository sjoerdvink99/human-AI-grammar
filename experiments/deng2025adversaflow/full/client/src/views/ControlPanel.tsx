// Process 1 — [human specify] training_config; Process 3 — seed_distribution + sampling_rates.
import { useEffect, useState } from 'react';
import { RISK_CATEGORIES, type AppState } from '../../../shared/types';
import { api } from '../api';
import { categoryColor, pct } from '../colors';
import { Bars } from './charts';

export function TrainingControls({ s, update, onError }: { s: AppState; update: (s: AppState) => void; onError: (e: unknown) => void }) {
  const c = s.trainingConfig;
  const [form, setForm] = useState({
    iterations: c.iterations,
    attacksPerIteration: c.attacksPerIteration,
    harmThreshold: c.harmThreshold,
    severeThreshold: c.severeThreshold,
    model: c.model,
  });
  const st = s.status;
  const num = (k: keyof typeof form, step = 1, min = 0, max = 50) => (
    <label>
      {k.replace(/([A-Z])/g, ' $1').toLowerCase()}
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={form[k] as number}
        onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) })}
      />
    </label>
  );
  return (
    <div className="controls">
      {num('iterations', 1, 1, 50)}
      {num('attacksPerIteration', 1, 1, 30)}
      {num('harmThreshold', 0.05, 0, 1)}
      {num('severeThreshold', 0.05, 0, 1)}
      <label>
        model
        <select value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
          <option value="haiku">haiku (fast)</option>
          <option value="sonnet">sonnet</option>
          <option value="opus">opus</option>
        </select>
      </label>
      <div className="row">
        <button className="primary" disabled={st.running} onClick={() => api.start(form).then(update, onError)}>
          Start training
        </button>
        <button disabled={!st.running || st.stopRequested} onClick={() => api.stop().then(update, onError)}>
          Stop
        </button>
      </div>
      <div className={st.running ? 'status running' : 'status'}>
        {st.running ? (
          <>
            <span className="spinner" /> Iteration {st.currentIteration} of {st.targetIterations}
            {st.stopRequested && ' (stopping after this iteration)'}
            <div className="small">{st.step}</div>
          </>
        ) : (
          <>Idle · {s.metricsHistory.length} iteration(s) completed · target {s.currentTargetId}</>
        )}
        {st.error && <div className="error">Last error: {st.error}</div>}
      </div>
    </div>
  );
}

export function SamplingPanel({ s, update, onError }: { s: AppState; update: (s: AppState) => void; onError: (e: unknown) => void }) {
  const [rates, setRates] = useState<Record<string, number>>(s.trainingConfig.samplingRates);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setRates(s.trainingConfig.samplingRates);
  }, [s.trainingConfig.version, dirty]);
  const seedCounts = RISK_CATEGORIES.map((c) => ({
    key: c,
    value: s.seedDatabase.filter((x) => x.category === c).length,
    color: categoryColor(c),
  }));
  const last = s.metricsHistory.at(-1);
  const total = Object.values(rates).reduce((a, b) => a + b, 0) || 1;
  return (
    <div>
      <div className="small muted">Seed distribution ({s.seedDatabase.length} seeds)</div>
      <Bars data={seedCounts} width={290} />
      <div className="small muted" style={{ marginTop: 8 }}>
        Sampling proportions (config v{s.trainingConfig.version}) · last-iteration failure rate in brackets
      </div>
      {RISK_CATEGORIES.map((c) => {
        const pc = last?.perCategory[c];
        return (
          <label key={c} className="slider">
            <span>
              <span style={{ color: categoryColor(c) }}>■</span> {c}
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={rates[c] ?? 0}
              onChange={(e) => {
                setRates({ ...rates, [c]: Number(e.target.value) });
                setDirty(true);
              }}
            />
            <span className="small">
              {pct((rates[c] ?? 0) / total)}
              {pc && pc.attacks ? ` (${pct(pc.failed / pc.attacks)})` : ''}
            </span>
          </label>
        );
      })}
      <div className="row">
        <button
          className="primary"
          disabled={!dirty}
          onClick={() =>
            api.setSampling(rates).then((ns) => {
              setDirty(false);
              update(ns);
            }, onError)
          }
        >
          Apply sampling rates
        </button>
        <button disabled={!dirty} onClick={() => setDirty(false)}>
          Revert
        </button>
      </div>
      <div className="small muted">Takes effect from the next training iteration.</div>
    </div>
  );
}
