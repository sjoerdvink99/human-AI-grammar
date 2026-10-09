import { useState } from 'react';
import type { Row } from '../../shared/dataset.ts';
import { graphToRegex, isUnconstrained, type ConstraintGraph } from '../../shared/constraints.ts';
import { sampleRows } from '../../shared/tools.ts';
import type { Generation } from '../../shared/types.ts';
import * as api from '../api.ts';
import { RecordCard } from './DatasetTable.tsx';
import { StateSeq, StateText } from './StateText.tsx';

export interface ForecastRound {
  regex: string;
  version: number;
  inputs: Row[];
  outputs: Generation[];
}

export function GenerationCard({ g, showRecord = true }: { g: Generation; showRecord?: boolean }) {
  return (
    <div className={`gen-card ${g.valid ? '' : 'invalid'}`}>
      {showRecord && <RecordCard row={g.input} />}
      <StateText segments={g.segments} />
      <div className="row small">
        <StateSeq states={g.states} />
        {g.valid ? (
          <span className="badge ok">satisfies constraints{g.attempts > 1 ? ' (after retry)' : ''}</span>
        ) : (
          <span className="badge bad">{g.issues.join('; ')}</span>
        )}
      </div>
    </div>
  );
}

/** Process 5: [tool select] forecast_inputs → [model_1 generate]~ → review → [human modify] graph → repeat. */
export function ForecastPanel({ dataset, graph, version, rounds, setRounds }: {
  dataset: Row[];
  graph: ConstraintGraph;
  version: number;
  rounds: ForecastRound[];
  setRounds: (f: (r: ForecastRound[]) => ForecastRound[]) => void;
}) {
  const [k, setK] = useState(6);
  const [keepInputs, setKeepInputs] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [view, setView] = useState<number | null>(null);
  const regex = graphToRegex(graph);
  const disabled = isUnconstrained(graph) || regex === null;

  async function run() {
    setLoading(true);
    setErr('');
    try {
      const last = rounds[rounds.length - 1];
      // [tool select]: sample records (or reuse the previous sample so rounds are comparable)
      const inputs = keepInputs && last && last.inputs.length === k ? last.inputs : sampleRows(dataset, k);
      const outputs = await api.generateBatch(inputs, graph);
      setRounds((r) => [...r, { regex: regex ?? '', version, inputs, outputs }]);
      setView(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const shown = view === null ? rounds[rounds.length - 1] : rounds[view];
  const validCount = shown?.outputs.filter((o) => o.valid).length ?? 0;

  return (
    <div className="panel-stack">
      <section>
        <h3>Global forecast</h3>
        <p className="muted">
          Samples records from the dataset and generates descriptions under the current constraint graph. Review them, edit the graph
          on the right, and forecast again until the outputs are satisfactory.
        </p>
        <div className="row">
          <label>
            sample size <input type="number" min={1} max={20} value={k} onChange={(e) => setK(Math.max(1, Math.min(20, Number(e.target.value))))} />
          </label>
          <label>
            <input type="checkbox" checked={keepInputs} onChange={(e) => setKeepInputs(e.target.checked)} /> reuse previous sample
          </label>
          <button onClick={run} disabled={disabled || loading} className="primary">
            {loading ? 'Forecasting…' : rounds.length ? 'Forecast again' : 'Forecast'}
          </button>
        </div>
        {disabled && <p className="muted">Define a constraint graph first.</p>}
        {err && <p className="error">{err}</p>}
      </section>
      {rounds.length > 0 && (
        <section>
          <div className="row">
            <b>Round</b>
            {rounds.map((r, i) => (
              <button
                key={i}
                className={`tab-small ${(view ?? rounds.length - 1) === i ? 'on' : ''}`}
                onClick={() => setView(i)}
                title={r.regex}
              >
                {i + 1}
              </button>
            ))}
          </div>
          {shown && (
            <>
              <p className="small">
                graph v{shown.version}: <code>{shown.regex}</code> · {validCount}/{shown.outputs.length} satisfy constraints
              </p>
              <div className="gen-grid">
                {shown.outputs.map((g, i) => (
                  <GenerationCard key={i} g={g} />
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
