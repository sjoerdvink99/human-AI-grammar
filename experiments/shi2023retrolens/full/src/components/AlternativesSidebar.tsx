/**
 * Process 2 — generate AI-assisted retrosynthetic route — and process 4 — explore alternatives.
 *
 * The button runs `[model generate]~` followed by `[tool_3 select]`, which puts the
 * highest-confidence route into the tree. The list below is `(ai_routes_1: artifact graph)*` with
 * `(route_confidences_1: evaluation numeric)*`; picking one is process 4's `[human select]`.
 */
import type { AiRoute, Assessment, RouteNode } from '../../shared/types';
import { store, useAppState } from '../state/useStore';
import { Molecule } from './Molecule';

function ConfidenceBar({ value }: { value: number }) {
  return (
    <div className="confidence">
      <div className="confidence-bar" style={{ width: `${Math.round(value * 100)}%` }} />
      <span className="confidence-value">{value.toFixed(2)}</span>
    </div>
  );
}

function RouteCard({
  route,
  selected,
  rank,
  onSelect,
}: {
  route: AiRoute;
  selected: boolean;
  rank: number;
  onSelect: () => void;
}) {
  return (
    <div className={`route-card ${selected ? 'selected' : ''}`}>
      <div className="route-card-head">
        <span className="route-id">
          {route.id}
          {rank === 0 && <span className="badge badge-top">highest confidence</span>}
        </span>
        <ConfidenceBar value={route.confidence} />
      </div>
      {route.rationale && <p className="route-rationale">{route.rationale}</p>}
      <ol className="route-steps">
        {route.steps.map((step, i) => (
          <li key={i}>
            <div className="step-head">
              <span className="step-reaction">{step.reactionName}</span>
              {step.conditions && <span className="step-conditions">{step.conditions}</span>}
            </div>
            <div className="step-molecules">
              <Molecule smiles={step.product} width={96} height={64} />
              <span className="retro-arrow">⇒</span>
              {step.reactants.map((r, j) => (
                <Molecule key={j} smiles={r} width={96} height={64} />
              ))}
            </div>
          </li>
        ))}
      </ol>
      <div className="route-card-foot">
        <span className="field-note">
          {route.availableLeaves.length} available / {route.unavailableLeaves.length} unavailable leaves
        </span>
        <button type="button" className={selected ? 'ghost' : 'primary small'} disabled={selected} onClick={onSelect}>
          {selected ? 'in the tree' : 'Use this route'}
        </button>
      </div>
    </div>
  );
}

export function AlternativesSidebar({
  selectedNode,
  selectedAssessment,
}: {
  selectedNode?: RouteNode;
  selectedAssessment?: Assessment;
}) {
  const state = useAppState();
  const canGenerate =
    selectedNode !== undefined &&
    selectedNode.children.length === 0 &&
    selectedAssessment?.ai_eligibility_1 === 'eligible';

  const ordered = [...state.ai_routes_1].sort((a, b) => b.confidence - a.confidence);

  return (
    <section className="panel">
      <h2>2 · AI route planner</h2>
      <p className="panel-hint">
        The planner continues the tree from the selected molecule, under{' '}
        <code>route_constraints_{state.constraintsVersion}</code>.
      </p>
      {selectedNode ? (
        <div className="selected-molecule">
          <Molecule smiles={selectedNode.smiles} width={160} height={100} />
          <div>
            <div className="mono small">{selectedNode.smiles}</div>
            {selectedAssessment && (
              <div className="field-note">
                {selectedAssessment.availability_1} · largest ring {selectedAssessment.largest_ring_1.size} ·{' '}
                {selectedAssessment.ai_eligibility_1}
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className="field-note">Select a molecule in the tree.</p>
      )}

      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={!canGenerate || state.generating}
          onClick={() => selectedNode && void store.generateAiRoutes(selectedNode.id)}
        >
          {state.generating ? 'Predicting routes…' : 'Generate AI routes'}
        </button>
        {state.ai_routes_1.length > 0 && state.aiTargetNodeId && (
          <button
            type="button"
            className="ghost"
            disabled={state.generating}
            onClick={() => void store.generateAiRoutes(state.aiTargetNodeId!)}
          >
            Regenerate
          </button>
        )}
      </div>
      {selectedNode && !canGenerate && (
        <p className="field-note">
          {selectedNode.children.length > 0
            ? 'This molecule is already deconstructed. Select an open molecule, or reopen this one from the revision panel.'
            : `tool_3 allocated this molecule to the chemist (${selectedAssessment?.ai_eligibility_1 ?? 'not assessed'}).`}
        </p>
      )}
      {state.generating && <div className="loading">the model is generating alternative routes…</div>}
      {state.modelError && <p className="error">{state.modelError}</p>}
      {state.rejectedRoutes.length > 0 && (
        <details className="rejected">
          <summary>{state.rejectedRoutes.length} predicted route(s) rejected by validation</summary>
          <ul>
            {state.rejectedRoutes.map((r, i) => (
              <li key={i}>{r.reason}</li>
            ))}
          </ul>
        </details>
      )}

      {ordered.length > 0 && (
        <>
          <h2 className="subhead">4 · Alternative routes</h2>
          <p className="panel-hint">
            <code>ai_routes_1</code> with <code>route_confidences_1</code>. Selecting one replaces the
            displayed AI branch.
          </p>
          <div className="route-cards">
            {ordered.map((route, i) => (
              <RouteCard
                key={route.id}
                route={route}
                rank={i}
                selected={state.selectedAiRouteId === route.id}
                onSelect={() => void store.selectAlternativeRoute(route.id)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
