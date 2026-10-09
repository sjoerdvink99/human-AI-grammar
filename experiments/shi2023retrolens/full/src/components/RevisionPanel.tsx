/**
 * Process 5 — AI-assisted revision of retrosynthetic routes.
 *
 * `[human select]`   mark problematic molecules
 * `[human specify]`  criteria and weights
 * `[tool_3 extract]` → `[tool_3 compose]` → `[tool_3 evaluate]` → `[tool_3 rank]`
 * `[human select]`   pick a plan
 * `[human modify]`   apply it, returning to `route_2` — the loop
 */
import { PROBLEM_LABELS, RANKING_CRITERIA, type ProblemKind, type RouteNode } from '../../shared/types';
import { store, useAppState } from '../state/useStore';
import { Molecule } from './Molecule';

const PROBLEM_KINDS = Object.keys(PROBLEM_LABELS) as ProblemKind[];

export function RevisionPanel({ selectedNode }: { selectedNode?: RouteNode }) {
  const state = useAppState();
  const scoreById = new Map(state.plan_scores_1.map((s) => [s.planId, s]));
  const marked = state.problematic_molecules_1;
  const alreadyMarked = selectedNode && marked.find((p) => p.nodeId === selectedNode.id);

  return (
    <section className="panel">
      <h2>5 · Revise a problematic route</h2>

      <p className="panel-hint">
        Mark the molecules that make the route unsatisfactory, weight the criteria, and{' '}
        <code>tool_3</code> proposes revision plans.
      </p>

      <div className="label">problematic_molecules_1</div>
      {selectedNode ? (
        <div className="mark-row">
          <span className="mono small">{selectedNode.smiles}</span>
          <div className="chips">
            {PROBLEM_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                className={alreadyMarked?.problem === kind ? 'toggle on danger' : 'toggle'}
                onClick={() => store.markProblematic(selectedNode.id, kind)}
              >
                {PROBLEM_LABELS[kind]}
              </button>
            ))}
            {alreadyMarked && (
              <button type="button" className="link" onClick={() => store.unmarkProblematic(selectedNode.id)}>
                unmark
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="field-note">Select a molecule in the tree to mark it.</p>
      )}

      {marked.length > 0 && (
        <ul className="marked-list">
          {marked.map((p) => (
            <li key={p.nodeId}>
              <Molecule smiles={p.smiles} width={72} height={52} />
              <span className="mono small">{p.smiles}</span>
              <span className="badge badge-problem">{PROBLEM_LABELS[p.problem]}</span>
              <button type="button" className="link" onClick={() => store.unmarkProblematic(p.nodeId)}>
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="label">ranking_preferences_1 · criteria and weights</div>
      <div className="weights">
        {RANKING_CRITERIA.map((criterion) => (
          <div className="weight-row" key={criterion.key}>
            <label htmlFor={`w-${criterion.key}`} title={criterion.hint}>
              {criterion.label}
            </label>
            <input
              id={`w-${criterion.key}`}
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={state.ranking_preferences_1.weights[criterion.key]}
              onChange={(e) => store.setRankingWeight(criterion.key, Number(e.target.value))}
            />
            <span className="weight-value">
              {state.ranking_preferences_1.weights[criterion.key].toFixed(2)}
            </span>
          </div>
        ))}
      </div>

      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={marked.length === 0 || state.recommending}
          onClick={() => void store.recommendRevisions()}
        >
          {state.recommending ? 'Ranking revisions…' : 'Suggest revisions'}
        </button>
      </div>
      {state.revisionError && <p className="error">{state.revisionError}</p>}

      {state.candidate_steps_1.length > 0 && (
        <details className="rejected" open={false}>
          <summary>candidate_steps_1 · {state.candidate_steps_1.length} revisable step(s)</summary>
          <ul>
            {state.candidate_steps_1.map((s) => (
              <li key={s.id}>
                {s.reactionName} on <span className="mono small">{s.smiles}</span> (depth {s.depth}, discards{' '}
                {s.discardedNodeCount} molecule(s))
              </li>
            ))}
          </ul>
        </details>
      )}

      {state.ranked_plans_1.length > 0 && (
        <>
          <div className="label">ranked_plans_1 · plan_scores_1</div>
          <ol className="plan-list">
            {state.ranked_plans_1.map((plan) => {
              const score = scoreById.get(plan.id);
              const chosen = state.chosen_revision_1?.id === plan.id;
              return (
                <li key={plan.id} className={chosen ? 'plan chosen' : 'plan'}>
                  <div className="plan-head">
                    <span className="plan-id">{plan.id}</span>
                    <div className="confidence">
                      <div
                        className="confidence-bar score"
                        style={{ width: `${Math.round((score?.total ?? 0) * 100)}%` }}
                      />
                      <span className="confidence-value">{(score?.total ?? 0).toFixed(2)}</span>
                    </div>
                  </div>
                  <p className="plan-description">{plan.description}</p>
                  {score && (
                    <ul className="criterion-list">
                      {RANKING_CRITERIA.map((c) => (
                        <li key={c.key}>
                          <span>{c.label}</span>
                          <span className="criterion-bar">
                            <span style={{ width: `${Math.round(score.perCriterion[c.key] * 100)}%` }} />
                          </span>
                          <span className="criterion-value">{score.perCriterion[c.key].toFixed(2)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    className={chosen ? 'ghost' : 'primary small'}
                    onClick={() => store.chooseRevision(plan.id)}
                  >
                    {chosen ? 'chosen' : 'Choose this plan'}
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}

      {state.chosen_revision_1 && (
        <div className="apply-revision">
          <div className="label">chosen_revision_1</div>
          <p className="plan-description">{state.chosen_revision_1.description}</p>
          <button type="button" className="primary" onClick={() => void store.applyChosenRevision()}>
            Apply revision and continue
          </button>
          <p className="field-note">
            The steps it names are reopened so you can deconstruct them again, by hand or with the AI
            planner. The current version of the route stays in the history.
          </p>
        </div>
      )}

      {state.revisionRounds.length > 0 && (
        <details className="rejected">
          <summary>{state.revisionRounds.length} revision round(s) completed</summary>
          <ol>
            {state.revisionRounds.map((round, i) => (
              <li key={i}>
                {round.planId} → route revision {round.routeRevision}: {round.description}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
