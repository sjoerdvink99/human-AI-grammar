/**
 * Process 6 — reconfigure retrosynthetic constraints.
 *
 * `[human modify]` on `(route_constraints_1: instruction record)`. Editing is available at any
 * point during route construction, as the design's description requires.
 */
import { useEffect, useState } from 'react';
import { REACTION_CLASSES, type RouteConstraints } from '../../shared/types';
import { store, useAppState } from '../state/useStore';

export function ConstraintsPanel() {
  const state = useAppState();
  const [draft, setDraft] = useState<RouteConstraints>(state.route_constraints);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setDraft(state.route_constraints);
  }, [state.route_constraints]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(state.route_constraints);

  const toggleClass = (list: 'avoidReactionClasses' | 'preferredReactionClasses', cls: string) => {
    const current = draft[list];
    const other = list === 'avoidReactionClasses' ? 'preferredReactionClasses' : 'avoidReactionClasses';
    setDraft({
      ...draft,
      [list]: current.includes(cls) ? current.filter((c) => c !== cls) : [...current, cls],
      [other]: draft[other].filter((c) => c !== cls),
    });
  };

  return (
    <section className="panel">
      <h2>
        6 · Route constraints
        <button type="button" className="link right" onClick={() => setOpen(!open)}>
          {open ? 'hide' : 'edit'}
        </button>
      </h2>
      <p className="panel-hint">
        <code>route_constraints_{state.constraintsVersion}</code> guides every AI route prediction and is
        enforced when predictions are validated.
      </p>
      <ul className="constraint-summary">
        <li>at most {state.route_constraints.maxSteps} steps</li>
        <li>at most {state.route_constraints.maxReactantsPerStep} reactants per step</li>
        {state.route_constraints.requirePurchasableLeaves && <li>all leaves must be purchasable</li>}
        {state.route_constraints.avoidReactionClasses.length > 0 && (
          <li>avoid: {state.route_constraints.avoidReactionClasses.join(', ')}</li>
        )}
        {state.route_constraints.preferredReactionClasses.length > 0 && (
          <li>prefer: {state.route_constraints.preferredReactionClasses.join(', ')}</li>
        )}
        {state.route_constraints.notes.trim() && <li>note: {state.route_constraints.notes}</li>}
      </ul>

      {open && (
        <div className="constraint-editor">
          <label className="label" htmlFor="max-steps">
            max steps per predicted route: {draft.maxSteps}
          </label>
          <input
            id="max-steps"
            type="range"
            min={1}
            max={6}
            value={draft.maxSteps}
            onChange={(e) => setDraft({ ...draft, maxSteps: Number(e.target.value) })}
          />
          <label className="label" htmlFor="max-reactants">
            max reactants per step: {draft.maxReactantsPerStep}
          </label>
          <input
            id="max-reactants"
            type="range"
            min={1}
            max={4}
            value={draft.maxReactantsPerStep}
            onChange={(e) => setDraft({ ...draft, maxReactantsPerStep: Number(e.target.value) })}
          />
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.requirePurchasableLeaves}
              onChange={(e) => setDraft({ ...draft, requirePurchasableLeaves: e.target.checked })}
            />
            every terminal reactant must be in the purchasable catalog
          </label>

          <div className="label">reaction classes</div>
          <div className="class-grid">
            {REACTION_CLASSES.map((cls) => {
              const avoided = draft.avoidReactionClasses.includes(cls);
              const preferred = draft.preferredReactionClasses.includes(cls);
              return (
                <div key={cls} className="class-row">
                  <span className={`class-name ${avoided ? 'avoided' : ''} ${preferred ? 'preferred' : ''}`}>
                    {cls}
                  </span>
                  <span className="class-actions">
                    <button
                      type="button"
                      className={preferred ? 'toggle on' : 'toggle'}
                      onClick={() => toggleClass('preferredReactionClasses', cls)}
                    >
                      prefer
                    </button>
                    <button
                      type="button"
                      className={avoided ? 'toggle on danger' : 'toggle'}
                      onClick={() => toggleClass('avoidReactionClasses', cls)}
                    >
                      avoid
                    </button>
                  </span>
                </div>
              );
            })}
          </div>

          <label className="label" htmlFor="constraint-notes">
            free-text requirement
          </label>
          <textarea
            id="constraint-notes"
            className="text-input"
            rows={2}
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            placeholder="e.g. keep the pyridine intact"
          />

          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={!dirty}
              onClick={() => store.updateConstraints(draft)}
            >
              Apply constraints
            </button>
            <button type="button" className="ghost" disabled={!dirty} onClick={() => setDraft(state.route_constraints)}>
              Revert
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
