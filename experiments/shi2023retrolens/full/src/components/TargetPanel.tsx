/**
 * Process 1 — assess molecule and allocate deconstruction.
 *
 * `(product_1: artifact formal)` is specified here; the three results of the tool chain
 * (`availability_1`, `largest_ring_1`, `ai_eligibility_1`) are shown next to it.
 */
import { useState } from 'react';
import { AI_ELIGIBILITY_LABELS, AVAILABILITY_LABELS, LARGEST_RING_THRESHOLD } from '../../shared/types';
import type { Assessment } from '../../shared/types';
import { store, useAppState } from '../state/useStore';
import { Molecule } from './Molecule';

const EXAMPLES: { label: string; smiles: string }[] = [
  { label: 'amide (AI-eligible)', smiles: 'O=C(Cc1ccccc1)NC1CCCCC1' },
  { label: 'biaryl amide', smiles: 'O=C(Nc1ccc(F)cc1)c1ccc(-c2cccnc2)cc1' },
  { label: 'macrocycle (too complex)', smiles: 'O=C1NCCCCCCCCCCCCCCNC(=O)c2ccccc21' },
  { label: 'catalog building block', smiles: 'NCc1ccccc1' },
];

export function AssessmentReadout({ assessment }: { assessment: Assessment }) {
  const ring = assessment.largest_ring_1;
  const barWidth = Math.min(100, (ring.size / 20) * 100);
  return (
    <div className="assessment">
      <div className="field">
        <span className="field-label">availability_1</span>
        <span className={`pill pill-${assessment.availability_1}`}>
          {AVAILABILITY_LABELS[assessment.availability_1]}
          {assessment.catalogMatch ? ` — ${assessment.catalogMatch.name} (${assessment.catalogMatch.supplier})` : ''}
        </span>
      </div>
      <div className="field">
        <span className="field-label">largest_ring_1</span>
        <div className="ring-meter">
          <div className="ring-bar" style={{ width: `${barWidth}%` }} />
          <div className="ring-threshold" style={{ left: `${(LARGEST_RING_THRESHOLD / 20) * 100}%` }} />
          <span className="ring-value">
            {ring.size === 0 ? 'acyclic' : `${ring.size}-membered`}
            {ring.ringSizes.length > 1 ? ` (rings: ${ring.ringSizes.join(', ')})` : ''}
          </span>
        </div>
        <span className="field-note">{ring.atomCount} heavy atoms · threshold {LARGEST_RING_THRESHOLD}</span>
      </div>
      <div className="field">
        <span className="field-label">ai_eligibility_1</span>
        <span className={`pill pill-${assessment.ai_eligibility_1}`}>
          {AI_ELIGIBILITY_LABELS[assessment.ai_eligibility_1]}
        </span>
      </div>
    </div>
  );
}

export function TargetPanel() {
  const state = useAppState();
  const [smiles, setSmiles] = useState(EXAMPLES[0].smiles);
  const [name, setName] = useState('');

  const submit = (value: string) => {
    if (!value.trim()) return;
    void store.submitProduct(value.trim(), name.trim() || undefined);
  };

  return (
    <section className="panel">
      <h2>1 · Target molecule</h2>
      <p className="panel-hint">
        Submit the molecule to deconstruct. <code>tool_1</code> checks the catalog, <code>tool_2</code>{' '}
        measures the largest ring, and <code>tool_3</code> allocates the deconstruction.
      </p>
      <label className="label" htmlFor="smiles">
        product_1 · SMILES
      </label>
      <textarea
        id="smiles"
        className="smiles-input"
        rows={3}
        value={smiles}
        spellCheck={false}
        onChange={(e) => setSmiles(e.target.value)}
      />
      <label className="label" htmlFor="target-name">
        name (optional)
      </label>
      <input
        id="target-name"
        className="text-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="working name for the target"
      />
      <div className="row">
        <button type="button" className="primary" disabled={state.assessing} onClick={() => submit(smiles)}>
          {state.assessing ? 'Assessing…' : 'Assess and start route'}
        </button>
      </div>
      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button
            key={ex.smiles}
            type="button"
            className="link"
            onClick={() => {
              setSmiles(ex.smiles);
              submit(ex.smiles);
            }}
          >
            {ex.label}
          </button>
        ))}
      </div>
      {state.assessError && <p className="error">{state.assessError}</p>}

      {state.assessment && (
        <>
          <div className="target-depiction">
            <Molecule smiles={state.assessment.product_1.smiles} width={260} height={160} />
          </div>
          <AssessmentReadout assessment={state.assessment} />
        </>
      )}
    </section>
  );
}
