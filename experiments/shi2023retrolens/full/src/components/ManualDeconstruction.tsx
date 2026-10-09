/**
 * Process 3 — manually deconstruct molecule.
 *
 * `[human decompose]`: the chemist edits the reaction of the selected molecule and draws its
 * reactants in the structure editor, producing `(manual_route_1: artifact graph)` and
 * `(reactants_1: artifact formal)*`. Applying it replaces any downstream steps under the molecule.
 */
import { useEffect, useState } from 'react';
import { REACTION_CLASSES, type ManualRoute, type RouteNode } from '../../shared/types';
import { findNode } from '../../shared/route';
import { validateStructures, type StructureCheck } from '../api';
import { store, useAppState } from '../state/useStore';
import { Molecule } from './Molecule';

const FRAGMENTS = ['NCc1ccccc1', 'OC(=O)c1ccccc1', 'Brc1ccccc1', 'OB(O)c1ccccc1', 'C1CCNCC1', 'O=Cc1ccccc1'];

export function ManualDeconstruction({ node }: { node: RouteNode }) {
  const state = useAppState();
  const [reactionName, setReactionName] = useState('amide coupling');
  const [conditions, setConditions] = useState('');
  const [inputs, setInputs] = useState<string[]>(['', '']);
  const [checks, setChecks] = useState<StructureCheck[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // A new selection starts a fresh deconstruction.
    setInputs(['', '']);
    setChecks([]);
  }, [node.id]);

  const nonEmpty = inputs.map((s) => s.trim()).filter(Boolean);
  const overLimit = nonEmpty.length > state.route_constraints.maxReactantsPerStep;
  const allValid =
    nonEmpty.length > 0 &&
    checks.length === nonEmpty.length &&
    checks.every((c) => c.valid) &&
    checks.map((c) => c.input).join('|') === nonEmpty.join('|');

  const check = async () => {
    setBusy(true);
    try {
      const { results } = await validateStructures(nonEmpty);
      setChecks(results);
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!allValid) return;
    const manual: ManualRoute = {
      targetNodeId: node.id,
      productSmiles: node.smiles,
      reactionName: reactionName.trim() || 'unspecified step',
      conditions: conditions.trim() || undefined,
      reactants_1: checks.map((c) => ({ smiles: c.input, canonicalSmiles: c.canonicalSmiles ?? c.input })),
    };
    await store.applyManualDeconstruction(manual);
  };

  const route = store.currentRoute();
  const stillSelected = route ? Boolean(findNode(route, node.id)) : false;

  return (
    <section className="panel">
      <h2>3 · Deconstruct by hand</h2>
      <p className="panel-hint">
        Draw the reactants of the reaction that makes <code>{node.smiles}</code>. Applying replaces
        everything already below this molecule.
      </p>

      <label className="label" htmlFor="reaction-name">
        reaction
      </label>
      <input
        id="reaction-name"
        className="text-input"
        list="reaction-classes"
        value={reactionName}
        onChange={(e) => setReactionName(e.target.value)}
      />
      <datalist id="reaction-classes">
        {REACTION_CLASSES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <label className="label" htmlFor="reaction-conditions">
        conditions (optional)
      </label>
      <input
        id="reaction-conditions"
        className="text-input"
        value={conditions}
        onChange={(e) => setConditions(e.target.value)}
        placeholder="EDC·HCl, DMAP, DCM, rt"
      />

      <div className="label">reactants_1 · structure editor</div>
      {inputs.map((value, i) => {
        const result = checks.find((c) => c.input === value.trim());
        return (
          <div className="reactant-row" key={i}>
            <textarea
              className="smiles-input small"
              rows={2}
              spellCheck={false}
              value={value}
              placeholder="SMILES of a reactant"
              onChange={(e) => {
                const next = [...inputs];
                next[i] = e.target.value;
                setInputs(next);
                setChecks([]);
              }}
            />
            <div className="reactant-preview">
              {value.trim() && result?.valid ? (
                <Molecule smiles={result.canonicalSmiles ?? value} width={120} height={80} />
              ) : (
                <span className="preview-empty">{result && !result.valid ? 'invalid' : 'no preview'}</span>
              )}
              {result?.valid && (
                <span className={`mini-pill pill-${result.availability_1}`}>
                  {result.catalogName ?? result.availability_1}
                </span>
              )}
            </div>
            {inputs.length > 1 && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setInputs(inputs.filter((_, j) => j !== i));
                  setChecks([]);
                }}
              >
                remove
              </button>
            )}
          </div>
        );
      })}

      <div className="row">
        <button type="button" className="ghost" onClick={() => setInputs([...inputs, ''])}>
          Add reactant
        </button>
        <button type="button" className="ghost" disabled={busy || nonEmpty.length === 0} onClick={() => void check()}>
          {busy ? 'Checking…' : 'Check structures'}
        </button>
      </div>

      <div className="fragments">
        <span className="field-note">insert a common building block:</span>
        {FRAGMENTS.map((f) => (
          <button
            key={f}
            type="button"
            className="link"
            onClick={() => {
              const idx = inputs.findIndex((v) => !v.trim());
              const next = [...inputs];
              if (idx === -1) next.push(f);
              else next[idx] = f;
              setInputs(next);
              setChecks([]);
            }}
          >
            {f}
          </button>
        ))}
      </div>

      {overLimit && (
        <p className="warning">
          {nonEmpty.length} reactants exceeds the current constraint of{' '}
          {state.route_constraints.maxReactantsPerStep} per step. You can still apply it by hand.
        </p>
      )}
      {checks.some((c) => !c.valid) && <p className="error">One or more structures are not valid SMILES.</p>}

      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={!allValid || !stillSelected}
          onClick={() => void apply()}
        >
          Apply manual deconstruction
        </button>
      </div>

      {state.manual_route_1 && (
        <p className="field-note">
          last manual step: {state.manual_route_1.productSmiles} via {state.manual_route_1.reactionName}
        </p>
      )}
    </section>
  );
}
