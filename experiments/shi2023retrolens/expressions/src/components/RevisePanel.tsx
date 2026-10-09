/**
 * Process 5 — the revision loop.
 *
 * (route_2) -> [human select] -> + (problematic_molecules_1)*
 *           -> [human specify] -> + (ranking_preferences_1)
 *           -> [tool_3 extract] -> (candidate_steps_1)*
 *           -> [tool_3 compose] -> (candidate_plans_1)*
 *           -> [tool_3 evaluate] -> (plan_scores_1)*
 *           -> [tool_3 rank] -> (ranked_plans_1)*
 *           -> [human select] -> (chosen_revision_1)
 *           -> [human modify] -> (route_2)        ← loop closes here
 *
 * Node selection happens on the canvas (RouteView); this panel holds the
 * preference form, the ranked list, and the apply control that closes the loop.
 */
import type { RankingPreferences } from '../types';
import type { System } from '../state/store';

const STRATEGIES: { id: RankingPreferences['strategy']; label: string; weights: RankingPreferences['weights'] }[] = [
  { id: 'balanced', label: 'balanced', weights: { feasibility: 0.4, availability: 0.4, brevity: 0.2 } },
  { id: 'shortest', label: 'shortest', weights: { feasibility: 0.2, availability: 0.2, brevity: 0.6 } },
  { id: 'stock_first', label: 'stock first', weights: { feasibility: 0.2, availability: 0.7, brevity: 0.1 } },
  { id: 'most_feasible', label: 'most feasible', weights: { feasibility: 0.7, availability: 0.2, brevity: 0.1 } },
];

export function RevisePanel({ sys }: { sys: System }) {
  const { state, scoreById } = sys;
  const prefs = state.ranking_preferences_1;
  const selectedNodes = state.problematic_molecules_1
    .map((id) => state.route_2?.nodes.find((n) => n.id === id))
    .filter(Boolean);

  if (!state.route_2) {
    return (
      <section className="panel">
        <header>
          <h2>5 · Revise</h2>
          <span className="tag tool">tool_3 chain</span>
        </header>
        <p className="hint">Needs a working route_2.</p>
      </section>
    );
  }

  return (
    <section className="panel">
      <header>
        <h2>5 · Revise (round {state.round})</h2>
        <span className="tag tool">human + tool_3</span>
      </header>

      <div className="step-block">
        <h3>
          <code>problematic_molecules_1</code>*
        </h3>
        <p className="hint">Click nodes in the route to mark them as problematic.</p>
        {selectedNodes.length === 0 ? (
          <p className="empty">Nothing selected.</p>
        ) : (
          <ul className="selection-list">
            {selectedNodes.map((n) => (
              <li key={n!.id}>
                <code>{n!.structure}</code>
                <button className="link" type="button" onClick={() => sys.toggleProblematic(n!.id)}>
                  remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="step-block">
        <h3>
          <code>ranking_preferences_1</code>
        </h3>
        <div className="segmented">
          {STRATEGIES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={prefs.strategy === s.id ? 'on' : ''}
              onClick={() => sys.setPreferences({ strategy: s.id, weights: s.weights })}
            >
              {s.label}
            </button>
          ))}
        </div>
        {(['feasibility', 'availability', 'brevity'] as const).map((k) => (
          <label key={k} className="field inline slider">
            <span>{k}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={prefs.weights[k]}
              onChange={(e) =>
                sys.setPreferences({
                  strategy: prefs.strategy,
                  weights: { ...prefs.weights, [k]: Number(e.target.value) },
                })
              }
            />
            <b>{prefs.weights[k].toFixed(2)}</b>
          </label>
        ))}
      </div>

      <button
        className="primary"
        type="button"
        disabled={!state.problematic_molecules_1.length || state.busy === 'revisions'}
        onClick={() => sys.computeRevisions()}
      >
        {state.busy === 'revisions' ? 'Ranking…' : 'Extract → compose → evaluate → rank'}
      </button>

      {state.ranked_plans_1.length > 0 && (
        <div className="step-block">
          <h3>
            <code>ranked_plans_1</code>* with <code>plan_scores_1</code>*
          </h3>
          <p className="hint">
            {state.candidate_steps_1.length} candidate steps composed into{' '}
            {state.candidate_plans_1.length} plans.
          </p>
          <ul className="plan-list">
            {state.ranked_plans_1.map((p) => {
              const sc = scoreById.get(p.id);
              const chosen = state.chosen_revision_1?.id === p.id;
              return (
                <li key={p.id} className={chosen ? 'chosen' : ''}>
                  <button type="button" className="plan" onClick={() => sys.chooseRevision(chosen ? null : p)}>
                    <span className="rank">#{p.rank}</span>
                    <span className="plan-body">
                      {p.steps.map((s) => (
                        <span key={s.id} className="plan-step">
                          <code>{s.targetStructure}</code> → {s.label} →{' '}
                          <code>{s.reactants.join(' + ')}</code>
                        </span>
                      ))}
                    </span>
                    <span className="score" title={JSON.stringify(sc?.components)}>
                      {(p.score ?? 0).toFixed(3)}
                    </span>
                  </button>
                  {sc && (
                    <small className="components">
                      feasibility {sc.components.feasibility} · availability{' '}
                      {sc.components.availability} · brevity {sc.components.brevity}
                      {sc.availableLeaves.length
                        ? ` · in stock: ${sc.availableLeaves.join(', ')}`
                        : ''}
                    </small>
                  )}
                </li>
              );
            })}
          </ul>

          <button
            className="primary"
            type="button"
            disabled={!state.chosen_revision_1 || state.busy === 'apply'}
            onClick={() => sys.applyRevision()}
          >
            {state.busy === 'apply'
              ? 'Applying…'
              : `Apply chosen_revision_1 → route_2 (round ${state.round + 1})`}
          </button>
        </div>
      )}
    </section>
  );
}
