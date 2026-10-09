/**
 * Process 1 — (product_1: artifact formal)
 *   -> [tool_1 match]   -> (availability_1: label categorical)
 *   -> [tool_2 extract] -> (largest_ring_1: artifact numeric)
 *   -> [tool_3 assign]  -> (ai_eligibility_1: label categorical)
 *
 * product_1 is `formal`, so it is shown in a monospace field; the three tool
 * results are shown as a labelled chip, a numeric bar, and a verdict.
 */
import { useState } from 'react';
import type { System } from '../state/store';

const EXAMPLES = ['CC(=O)Nc1ccccc1O', 'c1ccccc1C(=O)NCCO', 'C1CCC(CC1)N2CCOCC2', 'CCO'];

export function TargetPanel({ sys }: { sys: System }) {
  const { state } = sys;
  const [draft, setDraft] = useState(state.productDraft);
  const t = state.triage;

  return (
    <section className="panel">
      <header>
        <h2>1 · Target triage</h2>
        <span className="tag tool">tool_1 · tool_2 · tool_3</span>
      </header>

      <label className="field">
        <span>
          <code>product_1</code> — target structure
        </span>
        <input
          className="mono"
          value={draft}
          placeholder="structure string, e.g. CC(=O)Nc1ccccc1O"
          onChange={(e) => {
            setDraft(e.target.value);
            sys.setProductDraft(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) sys.runTriage(draft.trim());
          }}
        />
      </label>

      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            className="chip"
            type="button"
            onClick={() => {
              setDraft(ex);
              sys.setProductDraft(ex);
            }}
          >
            {ex}
          </button>
        ))}
      </div>

      <button
        className="primary"
        type="button"
        disabled={!draft.trim() || state.busy === 'triage'}
        onClick={() => sys.runTriage(draft.trim())}
      >
        {state.busy === 'triage' ? 'Running tools…' : 'Run triage'}
      </button>

      {t && (
        <div className="results">
          <div className="result-row">
            <code>availability_1</code>
            <span className={`pill ${t.availability_1}`}>
              {t.availability_1 === 'in_stock' ? 'in stock' : 'not in stock'}
            </span>
            <small>matched against {t.availability_detail.catalogSize} catalog entries</small>
          </div>

          <div className="result-row">
            <code>largest_ring_1</code>
            <span className="numeric">
              <b>{t.largest_ring_1}</b>
              <span className="bar" aria-hidden>
                <i style={{ width: `${Math.min(100, t.largest_ring_1 * 10)}%` }} />
              </span>
            </span>
            <small>{t.ring_sizes.length ? `ring sizes ${t.ring_sizes.join(', ')}` : 'acyclic'}</small>
          </div>

          <div className="result-row">
            <code>ai_eligibility_1</code>
            <span className={`pill ${t.ai_eligibility_1}`}>{t.ai_eligibility_1.replace('_', ' ')}</span>
          </div>

          <ul className="reasons">
            {t.eligibility_reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
