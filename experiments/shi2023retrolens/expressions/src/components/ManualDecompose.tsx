/**
 * Process 3 — (route_1 + product_1 + ai_eligibility_1)
 *             -> [human decompose]
 *             -> (manual_route_1: artifact graph) + (reactants_1: artifact formal)*
 *
 * A separate flow from process 2: the human does the decomposition themselves.
 * It is the only path available when ai_eligibility_1 is not "eligible", and it
 * stays available when it is.
 */
import { useState } from 'react';
import type { System } from '../state/store';
import { RouteView } from './RouteView';

export function ManualDecompose({ sys }: { sys: System }) {
  const { state } = sys;
  const [rows, setRows] = useState<string[]>(['', '']);

  if (!state.triage) {
    return (
      <section className="panel">
        <header>
          <h2>3 · Manual decomposition</h2>
          <span className="tag human">human decompose</span>
        </header>
        <p className="hint">Run triage first.</p>
      </section>
    );
  }

  const filled = rows.map((r) => r.trim()).filter(Boolean);

  return (
    <section className="panel">
      <header>
        <h2>3 · Manual decomposition</h2>
        <span className="tag human">human decompose</span>
      </header>
      <p className="hint">
        Decompose <code>{state.triage.product_1}</code> yourself into{' '}
        <code>reactants_1</code>*. Eligibility is <code>{state.triage.ai_eligibility_1}</code>.
      </p>

      {rows.map((row, i) => (
        <label className="field inline" key={i}>
          <span>reactant {i + 1}</span>
          <input
            className="mono"
            value={row}
            placeholder="structure string"
            onChange={(e) => setRows(rows.map((r, j) => (j === i ? e.target.value : r)))}
          />
        </label>
      ))}

      <div className="row-actions">
        <button className="secondary" type="button" onClick={() => setRows([...rows, ''])}>
          Add reactant
        </button>
        {rows.length > 2 && (
          <button className="secondary" type="button" onClick={() => setRows(rows.slice(0, -1))}>
            Remove last
          </button>
        )}
      </div>

      <button
        className="primary"
        type="button"
        disabled={filled.length < 1}
        onClick={() => sys.saveManualDecomposition(filled)}
      >
        Save manual_route_1
      </button>

      {state.manual && (
        <div className="step-block">
          <h3>
            <code>manual_route_1</code>
          </h3>
          <RouteView route={state.manual.manual_route_1} compact caption="manual_route_1" />
          <p className="hint">
            <code>reactants_1</code>*: {state.manual.reactants_1.map((r) => <code key={r}>{r}</code>)}
          </p>
        </div>
      )}
    </section>
  );
}
