/**
 * Process 6 — (route_2 + route_constraints_1) -> [human modify] -> (route_2 + route_constraints_2)
 *
 * An `instruction record`, so a form with one control per field. Editing bumps
 * the version; the route itself is carried forward unchanged, which is why the
 * panel shows which route version the constraints apply to.
 */
import { useEffect, useState } from 'react';
import type { RouteConstraints } from '../types';
import type { System } from '../state/store';

export function ConstraintsPanel({ sys }: { sys: System }) {
  const { state, constraints } = sys;
  const [draft, setDraft] = useState<RouteConstraints>(constraints);
  const [motifs, setMotifs] = useState(constraints.avoidMotifs.join(', '));

  useEffect(() => {
    setDraft(constraints);
    setMotifs(constraints.avoidMotifs.join(', '));
  }, [constraints]);

  const dirty =
    JSON.stringify({ ...draft, avoidMotifs: parseMotifs(motifs) }) !== JSON.stringify(constraints);

  return (
    <section className="panel">
      <header>
        <h2>6 · Constraints</h2>
        <span className="tag human">human modify</span>
      </header>
      <p className="hint">
        <code>route_constraints_{state.constraintsVersion}</code> — used by the generate step.
        {state.route_2 ? ' Applies to the current route_2.' : ''}
      </p>

      <label className="field inline">
        <span>max steps</span>
        <input
          type="number"
          min={1}
          max={8}
          value={draft.maxSteps}
          onChange={(e) => setDraft({ ...draft, maxSteps: clamp(e.target.value, 1, 8) })}
        />
      </label>

      <label className="field inline">
        <span>max reactants per step</span>
        <input
          type="number"
          min={1}
          max={4}
          value={draft.maxBranching}
          onChange={(e) => setDraft({ ...draft, maxBranching: clamp(e.target.value, 1, 4) })}
        />
      </label>

      <label className="field inline">
        <span>candidates to request</span>
        <input
          type="number"
          min={1}
          max={6}
          value={draft.candidateCount}
          onChange={(e) => setDraft({ ...draft, candidateCount: clamp(e.target.value, 1, 6) })}
        />
      </label>

      <label className="field checkbox">
        <input
          type="checkbox"
          checked={draft.requireAvailableLeaves}
          onChange={(e) => setDraft({ ...draft, requireAvailableLeaves: e.target.checked })}
        />
        <span>leaves must be in the catalog (enforced after generation)</span>
      </label>

      <label className="field">
        <span>avoid substrings in any node</span>
        <input
          className="mono"
          value={motifs}
          placeholder="e.g. [N+], S(=O)(=O)"
          onChange={(e) => setMotifs(e.target.value)}
        />
      </label>

      <label className="field">
        <span>notes for the model</span>
        <textarea
          rows={2}
          value={draft.notes}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </label>

      <button
        className="primary"
        type="button"
        disabled={!dirty}
        onClick={() => sys.updateConstraints({ ...draft, avoidMotifs: parseMotifs(motifs) })}
      >
        {dirty
          ? `Save as route_constraints_${state.constraintsVersion + 1}`
          : 'No unsaved changes'}
      </button>
    </section>
  );
}

function parseMotifs(s: string): string[] {
  return s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function clamp(v: string, lo: number, hi: number) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}
