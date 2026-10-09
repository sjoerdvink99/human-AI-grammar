/**
 * Process 2 — [model generate]~ then [tool_3 select]
 * Process 4 — (route_2 + ai_routes_1* + route_confidences_1*) -> [human select] -> (route_3 …)
 *
 * The collection (ai_routes_1)* is a gallery of compact route views, each with
 * its (route_confidences_1) value beside it. The tool's pick is marked; the
 * human's pick commits route_3. Generative output is reviewed here before it is
 * committed: rejected candidates are listed rather than silently dropped.
 */
import type { System } from '../state/store';
import { RouteView } from './RouteView';

export function CandidatePanel({ sys }: { sys: System }) {
  const { state } = sys;
  const eligible = state.triage?.ai_eligibility_1 === 'eligible';

  return (
    <section className="panel">
      <header>
        <h2>2 · AI routes</h2>
        <span className="tag model">model generate ~</span>
      </header>

      {!state.triage && <p className="hint">Run triage first.</p>}

      {state.triage && !eligible && (
        <p className="warn">
          <code>ai_eligibility_1 = {state.triage.ai_eligibility_1}</code> — generation is blocked for
          this target. Use the manual decomposition panel (process 3) instead.
        </p>
      )}

      {state.triage && eligible && (
        <button
          className="primary"
          type="button"
          disabled={state.busy === 'generate'}
          onClick={() => sys.generate()}
        >
          {state.busy === 'generate'
            ? 'Model is generating…'
            : state.ai_routes_1.length
              ? 'Regenerate candidates'
              : 'Generate candidate routes'}
        </button>
      )}

      {state.busy === 'generate' && (
        <div className="loading" role="status">
          <span className="spinner" aria-hidden /> waiting for {state.constraintsVersion > 1 ? `route_constraints_${state.constraintsVersion}` : 'route_constraints_1'}-conditioned candidates
        </div>
      )}

      {state.ai_routes_1.length > 0 && (
        <>
          <p className="hint">
            <code>ai_routes_1</code>* with <code>route_confidences_1</code>* ·{' '}
            <code>[tool_3 select]</code> picked #{state.tool_selected_index + 1}
            {state.ai_routes_1.length > 1 && (
              <>
                {' '}
                <button className="link" type="button" onClick={() => sys.reselect()}>
                  re-run select
                </button>
              </>
            )}
          </p>
          <div className="gallery">
            {state.ai_routes_1.map((r, i) => {
              const conf = state.route_confidences_1[i] ?? 0;
              const isToolPick = i === state.tool_selected_index;
              const isConfirmed = state.route_3 && sameRoute(state.route_3, r);
              return (
                <article
                  key={r.id}
                  className={`candidate ${isToolPick ? 'tool-pick' : ''} ${isConfirmed ? 'confirmed' : ''}`}
                >
                  <div className="candidate-head">
                    <strong>#{i + 1}</strong>
                    <span className="conf" title={`route_confidences_1[${i}]`}>
                      <span className="bar">
                        <i style={{ width: `${Math.round(conf * 100)}%` }} />
                      </span>
                      {conf.toFixed(2)}
                    </span>
                    {isToolPick && <span className="tag tool">tool pick → route_2</span>}
                  </div>
                  <RouteView route={r} compact caption={`ai_routes_1[${i}]`} />
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => sys.confirmRoute(r, `ai_routes_1[${i}]`)}
                  >
                    {isConfirmed ? 'Confirmed as route_3' : 'Confirm as route_3'}
                  </button>
                </article>
              );
            })}
          </div>
        </>
      )}

      {state.rejected.length > 0 && (
        <details className="rejected">
          <summary>{state.rejected.length} candidate(s) rejected by validation</summary>
          <ul>
            {state.rejected.map((r) => (
              <li key={r.index}>
                #{r.index + 1}: {r.reasons.join('; ')}
              </li>
            ))}
          </ul>
        </details>
      )}

      {state.route_2 && (
        <div className="confirm-current">
          <h3>4 · Confirm the working route</h3>
          <span className="tag human">human select</span>
          <button
            className="secondary"
            type="button"
            onClick={() => sys.confirmRoute(state.route_2!, `route_2 (round ${state.round})`)}
          >
            Confirm current route_2 as route_3
          </button>
          {state.route_3 && (
            <p className="hint">
              <code>route_3</code> is set — {state.route_3.nodes.length} nodes,{' '}
              {state.route_3.steps.length} steps.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function sameRoute(a: { nodes: unknown[]; steps: unknown[] }, b: { nodes: unknown[]; steps: unknown[] }) {
  return JSON.stringify(a.nodes) === JSON.stringify(b.nodes) && JSON.stringify(a.steps) === JSON.stringify(b.steps);
}
